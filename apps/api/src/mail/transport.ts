import nodemailer from "nodemailer";
import { env } from "../config/env.js";

/**
 * SMTP-Transport. Lokal: Mailpit (docker compose, http://localhost:8025).
 * Produktiv: beliebiger SMTP-Relay (z. B. Exchange Online / SMTP AUTH) oder – über den
 * Graph-Mail-Adapter – Microsoft 365 (siehe docs/microsoft-365.md).
 */
export const mailTransport = nodemailer.createTransport({
  host: env.SMTP_HOST,
  port: env.SMTP_PORT,
  secure: env.SMTP_SECURE,
  auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } : undefined,
});

export interface OutgoingMail {
  to: string;
  subject: string;
  html: string;
  text: string;
  icalEvent?: { filename: string; method: "REQUEST" | "CANCEL" | "PUBLISH"; content: string };
}

export interface MailSender {
  send(mail: OutgoingMail): Promise<{ messageId?: string }>;
}

export const smtpSender: MailSender = {
  async send(mail) {
    const info = await mailTransport.sendMail({
      from: env.MAIL_FROM,
      to: mail.to,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      icalEvent: mail.icalEvent,
    });
    return { messageId: info.messageId };
  },
};
