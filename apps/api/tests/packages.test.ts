import { describe, expect, it } from "vitest";
import { resolvePackage } from "../src/domain/packages.js";
import { allowedTargets, canTransition } from "../src/domain/statuses.js";

describe("Paketregeln", () => {
  const rules = [
    { id: "1", name: "Alle Live", serviceId: null, category: "LIVE" as const, durationOptionId: null, priority: 0, isActive: true },
    { id: "2", name: "Live 4h", serviceId: null, category: "LIVE" as const, durationOptionId: "h4", priority: 0, isActive: true },
    { id: "3", name: "Townhall 4h", serviceId: "townhall", category: null, durationOptionId: "h4", priority: 0, isActive: true },
    { id: "4", name: "Inaktiv", serviceId: "townhall", category: null, durationOptionId: "h4", priority: 99, isActive: false },
  ];
  it("wählt die spezifischste aktive Regel", () => {
    expect(resolvePackage(rules, { serviceId: "townhall", category: "LIVE", durationOptionId: "h4" })!.name).toBe("Townhall 4h");
    expect(resolvePackage(rules, { serviceId: "webcast", category: "LIVE", durationOptionId: "h4" })!.name).toBe("Live 4h");
    expect(resolvePackage(rules, { serviceId: "webcast", category: "LIVE", durationOptionId: "h1" })!.name).toBe("Alle Live");
    expect(resolvePackage(rules, { serviceId: "x", category: "RECORDING", durationOptionId: "h1" })).toBeNull();
  });
});

describe("Statusmaschine", () => {
  it("erlaubt nur definierte Übergänge je Rolle", () => {
    expect(canTransition("REQUESTED", "CANCELLED", "requester")).toBe(true);
    expect(canTransition("REQUESTED", "CONFIRMED", "requester")).toBe(false);
    expect(canTransition("OFFERED", "APPROVAL_PENDING", "requester")).toBe(true);
    expect(canTransition("CANCELLED", "CONFIRMED", "admin")).toBe(false);
    expect(allowedTargets("CONFIRMED", "admin").sort()).toEqual(["CANCELLED", "COMPLETED"]);
  });
});
