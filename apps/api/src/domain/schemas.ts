import { z } from "zod";

/** Leere Strings aus Formularen werden zu undefined, alle Texte werden getrimmt. */
const optionalText = (max: number) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : typeof v === "string" ? v.trim() : v), z.string().max(max, `Maximal ${max} Zeichen.`).optional());
const optionalInt = (min: number, max: number) =>
  z.preprocess((v) => (v === "" || v === null ? undefined : v), z.coerce.number().int("Bitte eine ganze Zahl angeben.").min(min, `Mindestens ${min}.`).max(max, `Höchstens ${max}.`).optional());

export const costCenterSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9-]{2,19}$/, "Kostenstelle: 3–20 Zeichen, nur Buchstaben, Ziffern und Bindestrich.");

export const bookingDetailsSchema = z.object({
  requesterName: z.string().trim().min(2, "Bitte gib deinen Namen an.").max(120),
  requesterEmail: z.string().trim().toLowerCase().email("Bitte gib eine gültige E-Mail-Adresse an.").max(200),
  title: z.string().trim().min(3, "Der Titel muss mindestens 3 Zeichen lang sein.").max(150, "Maximal 150 Zeichen."),
  costCenter: costCenterSchema,
  description: optionalText(2000),
  speakerCount: optionalInt(1, 50),
  technicalRequirements: optionalText(1000),
  microphones: optionalInt(0, 20),
  additionalSupport: optionalText(1000),
  specialRequests: optionalText(1000),
});

export const createBookingSchema = bookingDetailsSchema.extend({
  serviceId: z.string().uuid("Bitte wähle einen Service."),
  durationOptionId: z.string().uuid("Bitte wähle eine Dauer."),
  startsAt: z.string().datetime({ offset: true, message: "Bitte wähle einen gültigen Termin." }),
});
export type CreateBookingInput = z.infer<typeof createBookingSchema>;

export const updateBookingSchema = createBookingSchema.partial().extend({
  version: z.number().int().positive(),
});
export type UpdateBookingInput = z.infer<typeof updateBookingSchema>;

export const statusChangeSchema = z.object({
  status: z.enum(["REQUESTED", "IN_REVIEW", "OFFERED", "APPROVAL_PENDING", "CONFIRMED", "COMPLETED", "REJECTED", "CANCELLED"]),
  comment: optionalText(1000),
});

export const cancelSchema = z.object({ reason: optionalText(1000) });

export const offerItemSchema = z.object({
  label: z.string().trim().min(1, "Bezeichnung fehlt.").max(200),
  quantity: z.coerce.number().positive().max(1000),
  unitPriceCents: z.coerce.number().int().min(0).max(100_000_00),
});
export const createOfferSchema = z.object({
  items: z.array(offerItemSchema).min(1, "Mindestens eine Position.").max(30),
  validUntil: z.string().datetime({ offset: true }).optional(),
  notes: optionalText(2000),
});
export const respondOfferSchema = z.discriminatedUnion("accept", [
  z.object({ accept: z.literal(true), costCenter: costCenterSchema }),
  z.object({ accept: z.literal(false), reason: optionalText(1000) }),
]);

export const rescheduleSchema = z.object({
  startsAt: z.string().datetime({ offset: true }),
  reason: optionalText(1000),
});
export const decideRescheduleSchema = z.object({ accept: z.boolean(), note: optionalText(1000) });
export const noteSchema = z.object({ body: z.string().trim().min(1).max(4000) });

export const listQuerySchema = z.object({
  scope: z.enum(["upcoming", "past", "open", "cancelled", "all"]).default("all"),
  status: z.string().optional(),
  serviceId: z.string().uuid().optional(),
  from: z.string().date().optional(),
  to: z.string().date().optional(),
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
