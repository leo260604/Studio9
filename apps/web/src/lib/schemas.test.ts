import { describe, expect, it } from "vitest";
import { detailsSchema } from "./schemas";

describe("Formularvalidierung Buchungsdetails", () => {
  const valid = { requesterName: "Anna Berger", requesterEmail: "anna@example.com", title: "Onboarding", costCenter: "KST-4711" };
  it("akzeptiert gültige Pflichtangaben und leere optionale Felder", () => {
    expect(detailsSchema.safeParse({ ...valid, speakerCount: "", microphones: "" }).success).toBe(true);
  });
  it("meldet fehlerhafte Eingaben feldgenau", () => {
    const r = detailsSchema.safeParse({ requesterName: "A", requesterEmail: "x", title: "", costCenter: "!", speakerCount: "0", microphones: "21" });
    expect(r.success).toBe(false);
    const fields = new Set(r.error!.issues.map((i) => i.path[0]));
    expect([...fields].sort()).toEqual(["costCenter", "microphones", "requesterEmail", "requesterName", "speakerCount", "title"]);
  });
});
