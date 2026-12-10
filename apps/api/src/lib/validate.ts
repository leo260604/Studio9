import type { z } from "zod";
import { badRequest } from "./errors.js";

/** Validiert Eingaben serverseitig und liefert feldgenaue Fehlermeldungen (für barrierearme Formulare). */
export function validate<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of result.error.issues) {
      const key = issue.path.join(".") || "_";
      fieldErrors[key] ??= issue.message;
    }
    throw badRequest("Bitte überprüfe deine Eingaben.", { fieldErrors });
  }
  return result.data;
}
