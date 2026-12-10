/**
 * Minimaler Test-Mailserver für die lokale Entwicklung ohne Docker.
 * Nimmt E-Mails per SMTP (Port 1025) an und zeigt sie unter http://localhost:8025 an.
 * Mit Docker wird stattdessen Mailpit verwendet (docker compose up mailpit).
 */
import { createServer } from "node:http";
import { SMTPServer } from "smtp-server";

interface Mail { id: number; from: string; to: string[]; subject: string; html: string; text: string; receivedAt: string }
const mails: Mail[] = [];

function decodeQP(s: string) {
  return s.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
}
function extractPart(raw: string, type: string) {
  const idx = raw.search(new RegExp(`Content-Type: ${type}`, "i"));
  if (idx < 0) return "";
  const rest = raw.slice(idx);
  const body = rest.slice(rest.search(/\r?\n\r?\n/) + 2);
  const end = body.search(/\r?\n--/);
  const part = end >= 0 ? body.slice(0, end) : body;
  const header = rest.slice(0, rest.search(/\r?\n\r?\n/));
  if (/base64/i.test(header)) return Buffer.from(part.replace(/\s/g, ""), "base64").toString("utf8");
  if (/quoted-printable/i.test(header)) return Buffer.from(decodeQP(part), "latin1").toString("utf8");
  return part;
}
function decodeSubject(s: string) {
  return s.replace(/\?=\s+=\?/g, "?==?").replace(/=\?utf-8\?([QB])\?([^?]*)\?=/gi, (_, enc, txt) =>
    enc.toUpperCase() === "B" ? Buffer.from(txt, "base64").toString("utf8") : Buffer.from(decodeQP(txt.replace(/_/g, " ")), "latin1").toString("utf8"),
  );
}

const smtp = new SMTPServer({
  authOptional: true,
  disabledCommands: ["STARTTLS"],
  onData(stream, session, cb) {
    const chunks: Buffer[] = [];
    stream.on("data", (c: Buffer) => chunks.push(c));
    stream.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      const subjectLine = raw.match(/^Subject: (.*(?:\r?\n[ \t].*)*)/im)?.[1] ?? "";
      const mail: Mail = {
        id: mails.length + 1,
        from: session.envelope.mailFrom ? session.envelope.mailFrom.address : "",
        to: session.envelope.rcptTo.map((r) => r.address),
        subject: decodeSubject(subjectLine.replace(/\r?\n[ \t]/g, " ")),
        html: extractPart(raw, "text/html"),
        text: extractPart(raw, "text/plain"),
        receivedAt: new Date().toISOString(),
      };
      mails.unshift(mail);
      console.log(`✉  ${mail.to.join(", ")} – ${mail.subject}`);
      cb();
    });
  },
});
smtp.listen(Number(process.env.SMTP_CATCHER_PORT ?? 1025), () => console.log("SMTP-Catcher auf Port 1025"));

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
createServer((req, res) => {
  const m = req.url?.match(/^\/mail\/(\d+)$/);
  if (m) {
    const mail = mails.find((x) => x.id === Number(m[1]));
    res.writeHead(mail ? 200 : 404, { "content-type": "text/html; charset=utf-8", "content-security-policy": "script-src 'none'" });
    return res.end(mail ? mail.html || `<pre>${esc(mail.text)}</pre>` : "Nicht gefunden");
  }
  if (req.url === "/api/messages") {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(JSON.stringify(mails.map(({ html: _h, ...rest }) => rest)));
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(`<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="10"><title>Studio 9 – Test-Postfach</title>
<body style="font-family:system-ui;margin:0;display:grid;grid-template-columns:420px 1fr;height:100vh">
<div style="overflow:auto;border-right:1px solid #dce3e8"><h2 style="margin:0;padding:16px;background:#073C61;color:#fff">Test-Postfach (${mails.length})</h2>
${mails.map((x) => `<a target="v" href="/mail/${x.id}" style="display:block;padding:12px 16px;border-bottom:1px solid #eee;color:#0f2333;text-decoration:none"><b>${esc(x.subject)}</b><br><small>${esc(x.to.join(", "))} · ${new Date(x.receivedAt).toLocaleString("de-AT")}</small></a>`).join("")}
</div><iframe name="v" sandbox style="border:0;width:100%;height:100%"></iframe></body>`);
}).listen(Number(process.env.MAIL_UI_PORT ?? 8025), () => console.log("Test-Postfach: http://localhost:8025"));
