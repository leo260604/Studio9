# Architektur

## Überblick

```
┌──────────────────────┐   /api (JSON, Cookie-Session)   ┌───────────────────────────┐
│  apps/web            │ ──────────────────────────────► │  apps/api                 │
│  React 19 · Vite     │                                 │  Express 5 · Zod          │
│  Tailwind 4 · shadcn │ ◄────────────────────────────── │  Prisma 7 (adapter-pg)    │
│  React Query · RR    │                                 │  Jobs · Mail · M365-Hub   │
└──────────────────────┘                                 └──────┬──────────┬─────────┘
                                                                │          │ SMTP / Graph / Teams
                                                         ┌──────▼─────┐  ┌─▼──────────────┐
                                                         │ PostgreSQL │  │ Mailpit (lokal)│
                                                         └────────────┘  └────────────────┘
```

Monorepo mit npm-Workspaces. In Produktion liefert die API die gebaute SPA mit aus
(`WEB_DIST_DIR`) – ein Container, eine Origin (einfach für SSO, Cookies und SharePoint).

## Projektstruktur

```
apps/api
  prisma/schema.prisma, migrations/   Datenmodell + SQL-Constraints
  src/config/env.ts                   validierte Konfiguration (Zod)
  src/auth/                           Passwort-Hashing (Argon2id), Sessions, Middleware, Entra ID
  src/domain/                         Rollen/Rechte, Statusmaschine, Paketregeln, Eingabeschemas
  src/services/                       Buchungslogik, Verfügbarkeit, Dashboard, Benachrichtigungen
  src/routes/                         REST-Endpunkte
  src/mail/                           SMTP-Transport, HTML-Vorlagen, iCalendar
  src/integrations/                   Integrations-Hub + Microsoft 365 (Graph, Outlook, Teams)
  src/jobs/scheduler.ts               Versand, Erinnerungen, Ablauf von Reservierungen
  tests/                              Integrationstests gegen echte PostgreSQL
apps/web
  src/styles/theme.css                zentrale Farbpalette (austauschbar)
  src/brand/Logo.tsx                  Vektor-Schriftzug (austauschbar)
  src/components/ui                   shadcn/ui-Komponenten (Radix-basiert)
  src/components/calendar             Buchungskalender (Tag/Woche/Monat)
  src/pages, src/pages/admin          Seiten
```

## Doppelbuchungen – mehrstufiger Schutz

1. **Datenbank (maßgeblich):** Exclusion-Constraint
   `EXCLUDE USING gist (studio_id WITH =, tstzrange(starts_at, blocked_until) WITH &&) WHERE (holds_slot)`.
   `blocked_until = ends_at + Pufferzeit` – damit wird der Puffer in beide Richtungen eingehalten.
   PostgreSQL prüft atomar; zwei parallele Transaktionen können sich nicht beide durchsetzen.
2. **Transaktion + Advisory-Lock pro Studio:** serialisiert Schreibzugriffe, damit auch Regeln,
   die der Constraint nicht kennt (Sperrzeiten, Öffnungszeiten, Vorlauf), konsistent geprüft werden.
3. **Serverseitige Prüfung** `assertSlotBookable` mit verständlichen Fehlercodes (`SLOT_TAKEN`, `SLOT_BLOCKED`, …).
4. **Frontend** zeigt nur freie Slots und lädt den Kalender bei Konflikt neu (reine Komfortfunktion).

Getestet mit 12 gleichzeitigen Anfragen auf überlappende Slots: genau eine gewinnt (`tests/booking.test.ts`).

## Reservierungsregeln

`studio_settings.request_hold_hours`: Wie lange eine Anfrage im Status *Angefragt* den Slot hält.
Abgelaufene Reservierungen werden vom Job (und vor jeder Buchung) freigegeben (`holds_slot=false`,
Historie `HOLD_EXPIRED`). Nimmt das Studio-Team die Anfrage später in Prüfung, wird der Slot erneut
geprüft und belegt – ist er inzwischen vergeben, gibt es einen Konflikt. `0` = Anfragen halten keinen Slot.

## Buchungsworkflow

```
Angefragt ─► In Prüfung ─► Angebot erstellt ─► Freigabe ausstehend ─► Bestätigt ─► Abgeschlossen
   │             │               │  (Mitarbeiter bestätigt   │ (Team gibt frei)
   │             │               │   Angebot + Kostenstelle) │
   └─────────────┴───────────────┴───────────────────────────┴──► Abgelehnt / Storniert
```

Zulässige Übergänge je Rolle: `apps/api/src/domain/statuses.ts`. Jeder Wechsel erzeugt einen
Eintrag in `booking_history` (wer, wann, von/zu, Kommentar) und im Audit-Log.
Lehnt der Mitarbeiter ein Angebot ab, geht die Buchung zurück in *In Prüfung*.
Bearbeiten ist bis *In Prüfung* direkt möglich; danach über einen Antrag auf Terminänderung,
den das Team annimmt oder ablehnt.

## Zeitzonen

Alle Zeitpunkte werden als `timestamptz` (UTC) gespeichert. Öffnungszeiten sind „Minuten ab
Mitternacht“ in der Studio-Zeitzone (`Europe/Vienna`) und werden pro Kalendertag mit Luxon in UTC
umgerechnet – dadurch bleiben 08:00–18:00 auch an Tagen der Zeitumstellung korrekt. Das Frontend
stellt ebenfalls immer in `Europe/Vienna` dar, unabhängig von der Gerätezeitzone.

## Datenmodell (Auszug)

| Entität | Tabelle | Zweck |
|---|---|---|
| Users / Roles | `users`, `roles` | Benutzer, Rollen (Mitarbeiter, Studio-9-Admin, Systemadmin) |
| Sessions | `sessions` | serverseitige Sessions (nur Token-Hash gespeichert) |
| BookingServices | `booking_services`, `duration_options`, `package_rules` | Services, Dauern, konfigurierbare Paketzuordnung |
| Bookings | `bookings` | Buchungen inkl. Slot-Belegung (`holds_slot`, `blocked_until`) |
| BookingStatuses | `booking_statuses` | Status-Stammdaten |
| BookingHistory | `booking_history` | nachvollziehbare Statuswechsel und Änderungen |
| Offers | `offers` | versionierte Angebote mit Positionen |
| RescheduleRequests | `reschedule_requests` | Anträge auf Terminänderung |
| Availability | `availability` | wöchentliche Öffnungszeiten/Zeitfenster |
| BlockedTimes | `blocked_times` | Wartung, Feiertage, Schließungen |
| StudioSettings | `studio_settings`, `studios` | Puffer, Raster, Vorlauf, Reservierung, Erinnerung |
| Notifications | `notifications` | Outbox (E-Mail) + In-App-Benachrichtigungen |
| Audit | `audit_logs`, `system_settings` | Audit-Log, Systemeinstellungen |

Erweiterbarkeit: Jede Buchung referenziert ein `studio`. Weitere Studios = weiterer Datensatz
inkl. Einstellungen/Öffnungszeiten (UI für Studio-Auswahl ist eine kleine Folgeerweiterung).
Weitere Services/Dauern sind reine Stammdaten.

## API (Auszug)

| Methode | Pfad | Recht |
|---|---|---|
| POST | `/api/auth/login`, `/api/auth/logout` · GET `/api/auth/me` | – |
| GET | `/api/catalog`, `/api/catalog/package` | angemeldet |
| GET | `/api/calendar?from&to&durationOptionId` | angemeldet |
| GET/POST | `/api/bookings` | eigene Buchungen |
| GET/PATCH | `/api/bookings/:id` | Eigentümer oder Studio-Team |
| POST | `/api/bookings/:id/cancel` · `/reschedule` · `/offers/:offerId/respond` | Eigentümer |
| GET | `/api/me/dashboard`, `/api/me/notifications`, `/api/me/data-export` | angemeldet |
| GET | `/api/admin/dashboard`, `/api/admin/bookings[/:id]` | Studio-Team |
| POST | `/api/admin/bookings/:id/status` · `/offers` · `/notes` · `/reschedule/:rid/decide` | Studio-Team |
| GET/PUT | `/api/admin/settings`, `/api/admin/availability` | Studio-Team |
| GET/POST/DELETE | `/api/admin/blocked-times[/holidays]`, `/api/admin/package-rules` | Studio-Team |
| GET/POST/PATCH | `/api/system/users` | Systemadmin |
| GET/PUT | `/api/system/settings` · GET `/audit-logs`, `/notifications` · POST `/test-mail` | Systemadmin |

Fehlerformat: `{ "error": { "code": "SLOT_TAKEN", "message": "…", "details": { "fieldErrors": { … } } } }`.

## Sicherheit

- Passwörter mit Argon2id; Login-Rate-Limit (fehlgeschlagene Versuche), generelles API-Rate-Limit.
- Sessions: zufälliges 256-bit-Token im HttpOnly-Cookie, in der DB nur als SHA-256; absolute und
  Leerlauf-Ablaufzeit; Widerruf bei Rollenwechsel, Deaktivierung, Passwort-Reset.
- CSRF: SameSite-Cookies + Origin-Prüfung bei schreibenden Requests + JSON-only.
- Autorisierung ausschließlich serverseitig (Rechte-Matrix `domain/roles.ts`); fremde Buchungen → 404.
- Eingaben mit Zod validiert; Prisma-Queries parametrisiert (keine String-SQL); React escaped Ausgaben,
  E-Mail-Vorlagen escapen alle Benutzereingaben; strikte CSP über Helmet.
- Audit-Log ohne Inhaltsdaten; Kalender zeigt fremde Buchungen nur als „Belegt“; Datenexport für Benutzer.
- Konfiguration nur über Umgebungsvariablen, beim Start validiert; Secrets werden nicht geloggt.

## Technische Entscheidungen

- **Prisma 7.10** (aktuelle stabile Version; `latest` auf npm war zum Entwicklungszeitpunkt ein 8.0-RC).
- **TypeScript 5.9** statt 6/7: breiteste Kompatibilität mit Tooling.
- **Express 5** (native Async-Fehlerbehandlung), **Luxon** für Zeitzonen, **TanStack Query** für Server-State,
  **react-hook-form + Zod** für Formulare (gleiche Regeln wie Backend).
- shadcn/ui-Komponenten wurden als Quellcode angelegt (`components/ui`) und an die Designpalette angepasst.
- Keine roten Akzente: Fehler/destruktive Aktionen nutzen Bernstein (`--danger` in `theme.css`).
