import type { ServiceCategory } from "../generated/prisma/client.js";

export interface PackageRuleLike {
  id: string;
  name: string;
  serviceId: string | null;
  category: ServiceCategory | null;
  durationOptionId: string | null;
  priority: number;
  isActive: boolean;
}

/**
 * Wählt die passende Paketregel: Nur aktive Regeln, deren Kriterien (Service, Kategorie, Dauer) passen.
 * Spezifität: Service (4) > Kategorie (2) > Dauer (1); bei Gleichstand gewinnt die höhere Priorität.
 */
export function resolvePackage<T extends PackageRuleLike>(
  rules: T[],
  input: { serviceId: string; category: ServiceCategory; durationOptionId: string },
): T | null {
  const candidates = rules.filter(
    (r) =>
      r.isActive &&
      (r.serviceId === null || r.serviceId === input.serviceId) &&
      (r.category === null || r.category === input.category) &&
      (r.durationOptionId === null || r.durationOptionId === input.durationOptionId),
  );
  const score = (r: T) => (r.serviceId ? 4 : 0) + (r.category ? 2 : 0) + (r.durationOptionId ? 1 : 0);
  candidates.sort((a, b) => score(b) - score(a) || b.priority - a.priority);
  return candidates[0] ?? null;
}
