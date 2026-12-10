import { execSync } from "node:child_process";

/**
 * Bereitet die separate Testdatenbank vor: Migrationen anwenden (nicht destruktiv) und Stammdaten seeden
 * (idempotent). Jeder Test räumt seine Buchungsdaten selbst auf (siehe resetBookings in helpers.ts).
 */
export default function setup() {
  const url = process.env.TEST_DATABASE_URL ?? "postgresql://studio9:studio9@localhost:5432/studio9_test";
  const env = { ...process.env, DATABASE_URL: url, SEED_DEMO_DATA: "true", PRISMA_HIDE_UPDATE_MESSAGE: "1" };
  execSync("npx prisma migrate deploy", { env, stdio: "pipe" });
  execSync("npx tsx src/db/seed.ts", { env, stdio: "pipe" });
}
