# Microsoft-365-Integration

Studio 9 läuft ohne Microsoft-365-Zugangsdaten vollständig lokal. Alle Integrationen sind als
eigenständige Module umgesetzt und werden **nur** aktiv, wenn die zugehörigen Umgebungsvariablen
gesetzt sind. Im Code sind keine Tenant-IDs, Client-IDs, Secrets oder Berechtigungen hinterlegt –
alle unten genannten Werte müssen vom Microsoft-365-/Entra-Administrator von Porsche Informatik
bereitgestellt bzw. freigegeben werden.

Den aktuellen Status zeigt die Oberfläche unter **Systemeinstellungen → Integrationen**.

| Integration | Modul | Aktiv, wenn gesetzt |
|---|---|---|
| Entra ID Single Sign-on | `apps/api/src/auth/entra.ts`, Routen `/api/auth/entra/*` | `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET`, `ENTRA_REDIRECT_URI` |
| Microsoft Graph (App-Token) | `apps/api/src/integrations/m365/graph-client.ts` | `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, `ENTRA_CLIENT_SECRET` |
| Outlook-Kalender | `apps/api/src/integrations/m365/outlook-calendar.ts` | Graph + `GRAPH_CALENDAR_MAILBOX` |
| Microsoft Teams | `apps/api/src/integrations/m365/teams.ts` | `TEAMS_WEBHOOK_URL` |
| SharePoint (Einbettung) | CSP/Frame-Konfiguration in `apps/api/src/app.ts` | `FRAME_ANCESTORS` (+ ggf. `COOKIE_SAMESITE=none`) |
| SharePoint (Site-Zugriff) | vorbereitet, Status-Anzeige | `SHAREPOINT_SITE_ID` |

Alle Integrationen hängen am **Integrations-Hub** (`apps/api/src/integrations/index.ts`). Er wird
nach dem erfolgreichen Commit einer Buchungsänderung angestoßen (`booking.requested`,
`booking.confirmed`, `booking.rescheduled`, `booking.cancelled`). Fehler externer Systeme brechen
nie die Buchung ab, sondern werden geloggt und im Audit-Log als `integration.failed` vermerkt.
Weitere Ziele (z. B. Planner, Power Automate) werden als zusätzliche `IntegrationProvider` ergänzt.

---

## 1. Microsoft Entra ID – Single Sign-on

**Ablauf:** OpenID Connect, Authorization Code Flow mit PKCE (Bibliothek `openid-client`).
Beim ersten Login wird der Benutzer anhand der Object-ID (`oid`) angelegt; Name und E-Mail
werden bei jedem Login aktualisiert. Die Rolle wird aus den **App-Rollen** des Tokens abgeleitet.

**Benötigt vom Tenant-Administrator:**

1. App-Registrierung „Studio 9“ (Single tenant).
2. Redirect-URI (Typ *Web*): `https://<studio9-host>/api/auth/entra/callback` → `ENTRA_REDIRECT_URI`.
3. Client-Secret oder (empfohlen) Zertifikat → `ENTRA_CLIENT_SECRET`.
   *Hinweis:* Für Zertifikats-Authentifizierung muss `graph-client.ts`/`entra.ts` um
   `private_key_jwt` erweitert werden – Schnittstelle ist vorbereitet.
4. Delegierte Berechtigungen: `openid`, `profile`, `email` (`User.Read` optional). Admin-Consent.
5. App-Rollen anlegen (Vorschlag) und Gruppen zuweisen:
   - `Studio9.Admin` → Studio-9-Team
   - `Studio9.SysAdmin` → Systemadministration
   Zuordnung über `ENTRA_ROLE_MAP="Studio9.Admin=STUDIO_ADMIN,Studio9.SysAdmin=SYSTEM_ADMIN"`.
   Benutzer ohne App-Rolle erhalten die Rolle *Mitarbeiter*.
6. Optional: *Zuweisung erforderlich* aktivieren, um den Zugriff auf berechtigte Gruppen zu begrenzen.

Nach erfolgreicher Einführung: `LOCAL_AUTH_ENABLED=false` setzen (lokale Passwörter deaktiviert).

## 2. Microsoft Graph – Outlook-Kalender

Bestätigte Buchungen werden als Termin im **Ressourcenpostfach des Studios** angelegt, bei
Terminänderung aktualisiert und bei Stornierung abgesagt. Die Event-ID wird an der Buchung
gespeichert (`bookings.external_calendar_event_id`). Unabhängig davon erhält der Antragsteller
bei Bestätigung/Änderung/Stornierung eine iCalendar-Einladung (`.ics`) per E-Mail – das
funktioniert auch ganz ohne Graph.

**Benötigt:**

- Raum-/Ressourcenpostfach, z. B. `studio9@porsche-informatik.at` → `GRAPH_CALENDAR_MAILBOX`.
- Anwendungsberechtigung **`Calendars.ReadWrite`** (Application) mit Admin-Consent.
- **Einschränkung auf genau dieses Postfach** über *RBAC for Applications in Exchange Online*
  (Nachfolger der Application Access Policies), damit die App keine anderen Kalender lesen kann.

**Ausbaustufe (optional):** Verfügbarkeit zusätzlich aus dem Ressourcenkalender lesen
(`/users/{mailbox}/calendar/getSchedule`) und als Sperrzeiten übernehmen, wenn das Studio auch
direkt in Outlook gebucht wird.

## 3. Microsoft Teams

Statusmeldungen (neue Anfrage, Bestätigung, Stornierung) werden als Adaptive Card in einen
Teams-Kanal des Studio-9-Teams gepostet.

**Benötigt:** In Teams im Zielkanal einen *Workflows*-Flow „Post to a channel when a webhook
request is received“ anlegen; dessen URL → `TEAMS_WEBHOOK_URL`. Keine Graph-Berechtigung nötig.

Alternative mit Graph: `ChannelMessage.Send` ist nur **delegiert** verfügbar (keine reine
App-Berechtigung) – daher wurde bewusst der Webhook-Weg gewählt. Für Teams-Online-Meetings
zu Livestreams/Townhalls wäre `OnlineMeetings.ReadWrite.All` (Application) inkl.
*Application Access Policy* via PowerShell notwendig – als Ausbaustufe vorgesehen.

## 4. SharePoint

**Erreichbarkeit über SharePoint (Ziel laut Anforderung):**

- **Variante A (empfohlen): Link/Kachel** im SharePoint-Intranet auf die Studio-9-URL. Mit Entra
  SSO ist der Benutzer sofort angemeldet. Keine Sonderkonfiguration.
- **Variante B: Einbettung per iframe** (*Eingebettet*-Webpart oder SPFx-Webpart):
  - `FRAME_ANCESTORS="https://<tenant>.sharepoint.com"` setzen (CSP `frame-ancestors`).
  - Die Studio-9-Domain in SharePoint unter *Website-Einstellungen → HTML-Feldsicherheit* erlauben.
  - Da das Session-Cookie dann im Drittanbieter-Kontext gesendet werden muss:
    `COOKIE_SAMESITE=none` und `COOKIE_SECURE=true` (HTTPS zwingend). Browser mit blockierten
    Drittanbieter-Cookies (Safari, zukünftig Chrome) verhindern das Login im iframe – daher ist
    Variante A oder ein Hosting unter derselben Site-Domain (Reverse-Proxy) vorzuziehen.
- **Variante C: SPFx-Webpart** mit eigener Oberfläche, der die REST-API mit einem Entra-Token
  aufruft. Dafür müsste die API zusätzlich Bearer-Tokens (Audience = Studio-9-App) akzeptieren –
  die Middleware ist so aufgebaut, dass ein weiterer Authentifizierungsweg ergänzt werden kann.

**Site-Zugriff (z. B. Ablage von Angeboten oder Produktionsunterlagen):** Berechtigung
`Sites.Selected` (Application) + gezielte Freigabe der Site durch einen SharePoint-Admin;
Site-ID → `SHAREPOINT_SITE_ID`. Die Ablage-Logik ist noch **nicht implementiert** und in der
Oberfläche als „nicht konfiguriert“ gekennzeichnet.

## 5. E-Mail-Versand über Microsoft 365

Der Versand läuft über SMTP (`SMTP_*`). Für Exchange Online bestehen zwei Wege:

- **SMTP-Relay/Connector** des Mailgateways von Porsche Informatik (empfohlen, keine Credentials in der App).
- **Graph `Mail.Send`** (Application, eingeschränkt per RBAC for Applications auf ein Absenderpostfach):
  einen `MailSender` analog zu `smtpSender` in `apps/api/src/mail/transport.ts` implementieren.

SMTP AUTH für Exchange Online ist von Microsoft abgekündigt und sollte nicht mehr verwendet werden.

## Checkliste für die Freigabe

| # | Freigabe / Konfiguration | Verantwortlich |
|---|---|---|
| 1 | App-Registrierung, Redirect-URI, Secret/Zertifikat | Entra-Admin |
| 2 | App-Rollen + Gruppenzuweisung | Entra-Admin / Studio-9-Team |
| 3 | Ressourcenpostfach Studio 9 | Exchange-Admin |
| 4 | `Calendars.ReadWrite` + RBAC-Einschränkung auf Postfach | Exchange-/Entra-Admin |
| 5 | Teams-Workflow-Webhook im Studio-9-Kanal | Teams-Owner |
| 6 | SMTP-Relay oder `Mail.Send` (eingeschränkt) | Messaging-Team |
| 7 | SharePoint-Variante wählen; ggf. HTML-Feldsicherheit / `Sites.Selected` | SharePoint-Admin |
| 8 | Datenschutz: Verarbeitungsverzeichnis, Aufbewahrungsfrist bestätigen | Datenschutz |
