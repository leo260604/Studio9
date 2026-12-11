# Studio 9 – Buchungsplattform

Interne Webanwendung zur Buchung des Aufnahmestudios **Studio 9** von Porsche Informatik:
Videoaufnahmen, Interviews, Management-Statements, Schulungs- und Erklärvideos, Livestreams,
Townhalls, Webcasts und Live-Veranstaltungen.

- Mehrstufiger Buchungsprozess mit Echtzeit-Kalender (Tag/Woche/Monat), Pufferzeiten und Öffnungszeiten
- Doppelbuchungsschutz auf Datenbankebene (auch bei gleichzeitigen Anfragen)
- Workflow Anfrage → Prüfung → Angebot → Freigabe → Bestätigung → Abschluss, lückenlos protokolliert
- Administrationsbereich: Buchungsverwaltung, Angebote, Notizen, Öffnungs-/Sperrzeiten, Feiertage, Paketregeln, Benutzer & Rollen, Systemeinstellungen, Audit-Log
- E-Mail-Benachrichtigungen (Outbox, Wiederholung, iCalendar-Anhang) + In-App-Benachrichtigungen
- Microsoft-365-Integrationspunkte (Entra ID SSO, Outlook, Teams, SharePoint) – ohne Zugangsdaten lauffähig

Details: [Architektur](docs/architecture.md) · [Microsoft 365](docs/microsoft-365.md)

## Technologie

Frontend: React 19, TypeScript, Vite, Tailwind CSS 4, shadcn/ui (Radix), Lucide, Framer Motion, React Router, TanStack Query, react-hook-form · Backend: Node.js 22, Express 5, TypeScript, Zod, Prisma 7, PostgreSQL 16, Nodemailer, Luxon · Tests: Vitest, Supertest, Testing Library

## Start in VS Code (Schritt für Schritt)

Wichtig: `index.html` **nicht** direkt öffnen (Doppelklick, „Live Server“, „Open in Browser“). Die App wird von Vite gebaut und zeigt sonst nur einen Hinweis bzw. eine leere Seite.

**Variante A – nur ausprobieren, ohne Datenbank (Demo-Modus):**

1. Node.js 22 installieren (https://nodejs.org).
2. In VS Code: *Terminal → Neues Terminal*.
3. `npm install`
4. `npm run demo`
5. http://localhost:5173 öffnen und einen Demo-Zugang anklicken.

Im Demo-Modus läuft das Backend simuliert im Browser (Daten im localStorage, zurücksetzen über das Benutzermenü).

**Variante B – komplette App mit Datenbank:** siehe „Schnellstart mit Docker“ bzw. „Lokale Entwicklung“ unten, dann `npm run dev` und http://localhost:5173.

**Bleibt die Seite leer?** Im Browser `F12` → Reiter *Konsole* öffnen und die rote Fehlermeldung kopieren. Im VS-Code-Terminal stehen die Meldungen von API (`[api]`) und Oberfläche (`[web]`).

## Schnellstart mit Docker

```bash
docker compose up -d --build                # legt beim Start auch Stammdaten + Demo-Benutzer an (SEED_ON_START)
```

- App: http://localhost:4000
- Test-Postfach (Mailpit): http://localhost:8025

## Lokale Entwicklung (ohne Docker für die App)

Voraussetzungen: Node.js ≥ 22, PostgreSQL ≥ 14 (lokal oder `docker compose up -d db mailpit`).

```bash
cp .env.example .env                 # Werte prüfen
npm install
# Datenbanken anlegen (falls nicht per Docker):
#   CREATE USER studio9 WITH PASSWORD 'studio9' CREATEDB;
#   CREATE DATABASE studio9 OWNER studio9;  CREATE DATABASE studio9_test OWNER studio9;
npm run db:migrate                   # prisma migrate deploy
npm run db:seed
npm run mail:dev --workspace apps/api   # Test-Mailserver ohne Docker (SMTP 1025, UI http://localhost:8025)
npm run dev                          # API :4000 + Web :5173
```

Öffne http://localhost:5173.

### Demo-Zugänge (nur Seed-Daten, Passwort `Studio9-Demo!`)

| Rolle | E-Mail |
|---|---|
| Mitarbeiter | `mitarbeiter@studio9.local` (zweiter: `markus.huber@studio9.local`) |
| Studio-9-Administrator | `studio@studio9.local` |
| Systemadministrator | `admin@studio9.local` |

In Produktion `SEED_DEMO_DATA=false` setzen – dann werden nur Stammdaten angelegt.

## Tests

```bash
npm test                             # Backend + Frontend
npm run test --workspace apps/api    # Integrationstests gegen PostgreSQL (DB: studio9_test)
npm run test --workspace apps/web    # Komponenten-/Unit-Tests (jsdom)
npm run typecheck
```

Die Backend-Tests wenden Migrationen auf die separate Testdatenbank (`TEST_DATABASE_URL`) an und
räumen ihre Daten selbst auf. Abgedeckt:

| Bereich | Datei |
|---|---|
| Erfolgreiche Buchung, Paketzuordnung, Benachrichtigungen | `apps/api/tests/booking.test.ts` |
| Verhinderung von Doppelbuchungen inkl. Puffer, DB-Constraint | `apps/api/tests/booking.test.ts` |
| 12 gleichzeitige Buchungsanfragen → genau eine erfolgreich | `apps/api/tests/booking.test.ts` |
| Fehlerhafte Formulareingaben (feldgenaue Fehler), Termin-Regeln | `apps/api/tests/booking.test.ts`, `apps/web/src/lib/schemas.test.ts` |
| Stornierung, Statuswechsel, Angebot, Terminänderung, abgelaufene Reservierung | `apps/api/tests/workflow.test.ts` |
| Benutzerberechtigungen, Sessions, CSRF, Datenminimierung | `apps/api/tests/permissions.test.ts` |
| Zeitzonen & Sommerzeit (28.03./31.10.2027), Feiertage | `apps/api/tests/timezone.test.ts`, `apps/web/src/lib/time.test.ts` |
| Kalendernavigation, Tastaturbedienung | `apps/web/src/components/calendar/BookingCalendar.test.tsx` |

### Manuelle Testanleitung

1. Als **Mitarbeiter** anmelden → „Jetzt Studio buchen“ → Service + Dauer → freien Slot im Kalender → Details → Übersicht → absenden.
2. Bestätigungsseite mit Buchungsnummer prüfen; E-Mail im Test-Postfach (http://localhost:8025).
3. In einem zweiten Browserfenster als `markus.huber@…` denselben Slot versuchen → er ist als „Belegt“ markiert bzw. wird mit Hinweis abgelehnt.
4. Als **Studio-Team** → Buchungsverwaltung → Anfrage öffnen → „Angebot erstellen“.
5. Als Mitarbeiter → Buchung → Angebot & Kostenstelle bestätigen → Status „Freigabe ausstehend“.
6. Als Studio-Team → „Verbindlich bestätigen“ → E-Mail mit Kalendereinladung (.ics).
7. Als Mitarbeiter → „Terminänderung beantragen“ → Studio-Team nimmt an → Termin verschoben.
8. Kalender & Regeln: Pufferzeit/Öffnungszeiten ändern, Sperrzeit eintragen → Kalender aktualisiert sich.
9. Als **Systemadmin**: Rolle eines Benutzers ändern, Test-E-Mail senden, Audit-Log ansehen.

## Konfiguration

Alle Einstellungen über Umgebungsvariablen – siehe [`.env.example`](.env.example). Die API startet
nicht, wenn Pflichtwerte fehlen oder unsicher sind (z. B. `NODE_ENV=production` ohne `COOKIE_SECURE=true`).
Studio-Regeln (Puffer, Raster, Vorlauf, Reservierungsdauer, Erinnerungen, Wochenenden) werden im
Admin-Bereich gepflegt. Farbpalette: `apps/web/src/styles/theme.css`, Logo: `apps/web/src/brand/Logo.tsx`.

## Produktion – Hinweise

- Hinter einem HTTPS-Reverse-Proxy betreiben, `TRUST_PROXY=1`, `APP_URL`/`CORS_ORIGINS` auf die echte URL.
- Secrets (DB, SMTP, Entra) aus einem Secret Store injizieren, nicht in Dateien.
- Mehrere Instanzen sind möglich: Hintergrundjobs laufen per Advisory-Lock nur einmal gleichzeitig.
- Backups der PostgreSQL-Datenbank einplanen; Aufbewahrungsfrist in den Systemeinstellungen dokumentiert.

## Bekannte Grenzen / nächste Schritte

- Microsoft-365-Integrationen sind implementiert, aber mangels Tenant nicht gegen echte Dienste getestet (siehe Freigabe-Checkliste in `docs/microsoft-365.md`). SharePoint-Dokumentablage ist nur vorbereitet.
- Automatisierte Löschung nach Ablauf der Aufbewahrungsfrist ist dokumentiert, aber noch nicht als Job umgesetzt.
- UI für mehrere Studios (Datenmodell ist vorbereitet).
