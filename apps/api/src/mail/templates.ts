import { escapeHtml as e } from "../lib/html.js";

export interface MailContext {
  appUrl: string;
  recipientName?: string;
  bookingNumber?: string;
  title?: string;
  serviceName?: string;
  when?: string;
  statusLabel?: string;
  message?: string;
  reason?: string;
  offerTotal?: string;
  link?: string;
  requesterName?: string;
}

const C = { navy: "#073C61", blue: "#075781", accent: "#168DB4", light: "#E1F3F9", silver: "#DCE3E8", bg: "#F5F7F9" };

function layout(opts: { preheader: string; heading: string; intro: string; ctx: MailContext; cta?: string; rows?: [string, string | undefined][] }) {
  const rows = (opts.rows ?? [])
    .filter(([, v]) => v)
    .map(
      ([k, v]) =>
        `<tr><td style="padding:10px 0;color:#5b6b78;font-size:13px;width:38%;border-bottom:1px solid ${C.silver}">${e(k)}</td><td style="padding:10px 0;color:#0f2333;font-size:14px;font-weight:600;border-bottom:1px solid ${C.silver}">${e(v)}</td></tr>`,
    )
    .join("");
  const button = opts.ctx.link
    ? `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:28px 0 8px"><tr><td style="background:${C.accent};border-radius:10px"><a href="${e(opts.ctx.link)}" style="display:inline-block;padding:13px 24px;color:#fff;font-weight:600;font-size:14px;text-decoration:none">${e(opts.cta ?? "In Studio 9 öffnen")}</a></td></tr></table>`
    : "";
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${e(opts.heading)}</title></head>
<body style="margin:0;padding:0;background:${C.bg};font-family:'Segoe UI',Helvetica,Arial,sans-serif">
<span style="display:none;max-height:0;overflow:hidden">${e(opts.preheader)}</span>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${C.bg};padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 1px 3px rgba(7,60,97,.08)">
<tr><td style="background:${C.navy};padding:22px 32px"><span style="color:#fff;font-size:18px;font-weight:700;letter-spacing:.18em">STUDIO <span style="color:#3CC8E0">9</span></span></td></tr>
<tr><td style="padding:32px">
<h1 style="margin:0 0 12px;color:${C.navy};font-size:22px;line-height:1.3">${e(opts.heading)}</h1>
<p style="margin:0 0 20px;color:#334452;font-size:15px;line-height:1.6">${opts.ctx.recipientName ? `Hallo ${e(opts.ctx.recipientName)},<br>` : ""}${e(opts.intro)}</p>
${rows ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:${C.light};border-radius:12px;padding:6px 18px">${rows}</table>` : ""}
${opts.ctx.message ? `<p style="margin:20px 0 0;padding:14px 16px;border-left:3px solid ${C.accent};background:${C.bg};color:#334452;font-size:14px;line-height:1.6">${e(opts.ctx.message)}</p>` : ""}
${button}
</td></tr>
<tr><td style="padding:18px 32px;background:${C.bg};color:#6b7b88;font-size:12px;line-height:1.5">Studio 9 · Porsche Informatik · Diese Nachricht wurde automatisch versendet.</td></tr>
</table></td></tr></table></body></html>`;
}

function text(heading: string, intro: string, ctx: MailContext, rows: [string, string | undefined][]) {
  return [
    ctx.recipientName ? `Hallo ${ctx.recipientName},` : "",
    "",
    heading,
    intro,
    "",
    ...rows.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`),
    ctx.message ? `\n${ctx.message}` : "",
    ctx.link ? `\n${ctx.link}` : "",
    "\n— Studio 9, Porsche Informatik",
  ].join("\n");
}

export type TemplateKey =
  | "BOOKING_REQUESTED"
  | "BOOKING_REQUEST_RECEIVED_ADMIN"
  | "OFFER_CREATED"
  | "BOOKING_CONFIRMED"
  | "BOOKING_REJECTED"
  | "BOOKING_RESCHEDULED"
  | "RESCHEDULE_REQUESTED_ADMIN"
  | "BOOKING_CANCELLED"
  | "BOOKING_REMINDER"
  | "STATUS_CHANGED";

const definitions: Record<TemplateKey, (c: MailContext) => { subject: string; heading: string; intro: string; cta?: string }> = {
  BOOKING_REQUESTED: (c) => ({
    subject: `Buchungsanfrage ${c.bookingNumber} eingegangen`,
    heading: "Deine Anfrage ist eingegangen",
    intro: "Danke für deine Buchungsanfrage. Das Studio-9-Team prüft sie und meldet sich mit einem Angebot. Bitte beachte: Die Anfrage ist noch keine verbindliche Buchung.",
    cta: "Status verfolgen",
  }),
  BOOKING_REQUEST_RECEIVED_ADMIN: (c) => ({
    subject: `Neue Buchungsanfrage ${c.bookingNumber}: ${c.title}`,
    heading: "Neue Buchungsanfrage",
    intro: `${c.requesterName ?? "Ein Mitarbeiter"} hat eine neue Anfrage für Studio 9 gestellt.`,
    cta: "Anfrage prüfen",
  }),
  OFFER_CREATED: (c) => ({
    subject: `Angebot für ${c.bookingNumber} liegt vor`,
    heading: "Dein Angebot ist da",
    intro: "Das Studio-9-Team hat ein Angebot für deine Produktion erstellt. Bitte prüfe es und bestätige Angebot und Kostenstelle.",
    cta: "Angebot ansehen",
  }),
  BOOKING_CONFIRMED: (c) => ({
    subject: `Bestätigt: ${c.title} am ${c.when}`,
    heading: "Deine Buchung ist bestätigt",
    intro: "Deine Studio-Buchung ist verbindlich bestätigt. Wir freuen uns auf die Produktion!",
    cta: "Buchung öffnen",
  }),
  BOOKING_REJECTED: (c) => ({
    subject: `Anfrage ${c.bookingNumber} abgelehnt`,
    heading: "Deine Anfrage wurde abgelehnt",
    intro: "Leider kann deine Anfrage in dieser Form nicht umgesetzt werden. Gerne kannst du einen anderen Termin anfragen.",
  }),
  BOOKING_RESCHEDULED: (c) => ({
    subject: `Terminänderung für ${c.bookingNumber}`,
    heading: "Dein Termin wurde geändert",
    intro: "Der Termin deiner Buchung wurde geändert. Hier sind die aktuellen Daten.",
  }),
  RESCHEDULE_REQUESTED_ADMIN: (c) => ({
    subject: `Terminänderung beantragt: ${c.bookingNumber}`,
    heading: "Terminänderung beantragt",
    intro: `${c.requesterName ?? "Ein Mitarbeiter"} möchte den Termin einer Buchung verschieben.`,
    cta: "Antrag prüfen",
  }),
  BOOKING_CANCELLED: (c) => ({
    subject: `Storniert: ${c.bookingNumber} – ${c.title}`,
    heading: "Buchung storniert",
    intro: "Die folgende Buchung wurde storniert. Der Zeitslot ist wieder frei.",
  }),
  BOOKING_REMINDER: (c) => ({
    subject: `Erinnerung: ${c.title} – ${c.when}`,
    heading: "Bald ist es so weit",
    intro: "Kurze Erinnerung an deine anstehende Produktion im Studio 9. Bitte sei 15 Minuten vorher da.",
  }),
  STATUS_CHANGED: (c) => ({
    subject: `Status-Update ${c.bookingNumber}: ${c.statusLabel}`,
    heading: `Neuer Status: ${c.statusLabel}`,
    intro: "Der Status deiner Buchung hat sich geändert.",
  }),
};

export function renderTemplate(key: TemplateKey, ctx: MailContext) {
  const d = definitions[key](ctx);
  const rows: [string, string | undefined][] = [
    ["Buchungsnummer", ctx.bookingNumber],
    ["Titel", ctx.title],
    ["Service", ctx.serviceName],
    ["Termin", ctx.when],
    ["Status", ctx.statusLabel],
    ["Angebotssumme", ctx.offerTotal],
    ["Begründung", ctx.reason],
  ];
  return {
    subject: d.subject,
    html: layout({ preheader: d.intro, heading: d.heading, intro: d.intro, ctx, cta: d.cta, rows }),
    text: text(d.heading, d.intro, ctx, rows),
  };
}

export function subjectFor(key: TemplateKey, ctx: MailContext) {
  return definitions[key](ctx).subject;
}
