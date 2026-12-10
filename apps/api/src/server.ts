import { env } from "./config/env.js";
import { createApp } from "./app.js";
import { prisma } from "./db/prisma.js";
import { logger } from "./lib/logger.js";
import { startScheduler } from "./jobs/scheduler.js";

const app = createApp();
const server = app.listen(env.PORT, () => logger.info(`Studio 9 API läuft auf http://localhost:${env.PORT}`));
const stopJobs = startScheduler();

async function shutdown(signal: string) {
  logger.info({ signal }, "Fahre herunter …");
  stopJobs();
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
