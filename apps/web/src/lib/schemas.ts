import { z } from "zod";

/** Clientseitige Validierung – identische Regeln wie im Backend (dort wird zusätzlich geprüft). */
const optText = (max: number) => z.string().max(max, `Maximal ${max} Zeichen.`).optional().or(z.literal(""));
const optInt = (min: number, max: number) =>
  z.union([z.literal(""), z.coerce.number({ message: "Bitte eine Zahl angeben." }).int("Bitte eine ganze Zahl angeben.").min(min, `Mindestens ${min}.`).max(max, `Höchstens ${max}.`)]).optional();

export const detailsSchema = z.object({
  requesterName: z.string().trim().min(2, "Bitte gib deinen Namen an.").max(120),
  requesterEmail: z.string().trim().email("Bitte gib eine gültige E-Mail-Adresse an."),
  title: z.string().trim().min(3, "Der Titel muss mindestens 3 Zeichen lang sein.").max(150, "Maximal 150 Zeichen."),
  costCenter: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9-]{2,19}$/, "Kostenstelle: 3–20 Zeichen, nur Buchstaben, Ziffern und Bindestrich."),
  description: optText(2000),
  speakerCount: optInt(1, 50),
  technicalRequirements: optText(1000),
  microphones: optInt(0, 20),
  additionalSupport: optText(1000),
  specialRequests: optText(1000),
});
export type DetailsForm = z.input<typeof detailsSchema>;
