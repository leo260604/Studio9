import { config } from "dotenv";

config({ path: ["../../.env", ".env"], quiet: true });
import { defineConfig } from "prisma/config";

// Prisma 7 liest die Verbindung aus der Konfiguration statt aus schema.prisma.
// DATABASE_URL kommt aus der Umgebung (oder einer .env-Datei im Repository-Root).
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx src/db/seed.ts",
  },
  datasource: {
    url: process.env.DATABASE_URL ?? "postgresql://studio9:studio9@localhost:5432/studio9",
  },
});
