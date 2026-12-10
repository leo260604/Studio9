import express, { type ErrorRequestHandler } from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { pinoHttp } from "pino-http";
import { existsSync } from "node:fs";
import path from "node:path";
import { corsOrigins, env } from "./config/env.js";
import { prisma } from "./db/prisma.js";
import { AppError } from "./lib/errors.js";
import { logger } from "./lib/logger.js";
import { csrfGuard, loadUser } from "./auth/middleware.js";
import { authRouter } from "./routes/auth.routes.js";
import { catalogRouter } from "./routes/catalog.routes.js";
import { calendarRouter } from "./routes/calendar.routes.js";
import { bookingsRouter } from "./routes/bookings.routes.js";
import { adminRouter } from "./routes/admin.routes.js";
import { systemRouter } from "./routes/system.routes.js";
import { meRouter } from "./routes/me.routes.js";

export function createApp() {
  const app = express();
  app.set("trust proxy", env.TRUST_PROXY);
  app.disable("x-powered-by");

  const frameAncestors = env.FRAME_ANCESTORS.split(/[\s,]+/).filter(Boolean);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", "data:"],
          fontSrc: ["'self'", "data:"],
          connectSrc: ["'self'"],
          frameAncestors,
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          upgradeInsecureRequests: env.APP_URL.startsWith("https://") ? [] : null,
          formAction: ["'self'", "https://login.microsoftonline.com"],
        },
      },
      // Für SharePoint-Einbettung steuert frame-ancestors die Erlaubnis; X-Frame-Options würde sie blockieren.
      frameguard: frameAncestors.includes("'none'") ? { action: "deny" } : false,
      crossOriginEmbedderPolicy: false,
    }),
  );

  if (env.NODE_ENV !== "test") app.use(pinoHttp({
        logger,
        autoLogging: { ignore: (req) => req.url === "/api/health" },
        serializers: {
          req: (req) => ({ method: req.method, url: req.url }),
          res: (res) => ({ statusCode: res.statusCode }),
        },
      }));

  // CORS nur für explizit erlaubte Origins (lokal: Vite-Dev-Server)
  app.use((req, res, next) => {
    const origin = req.get("origin");
    if (origin && corsOrigins.includes(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Vary", "Origin");
      if (req.method === "OPTIONS") {
        res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE");
        res.setHeader("Access-Control-Allow-Headers", "Content-Type");
        return res.status(204).end();
      }
    }
    next();
  });

  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());

  app.get("/api/health", async (_req, res) => {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ status: "ok", time: new Date().toISOString() });
  });

  app.use(
    "/api",
    rateLimit({
      windowMs: 60_000,
      limit: env.NODE_ENV === "test" ? 100_000 : 300,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      message: { error: { code: "RATE_LIMITED", message: "Zu viele Anfragen. Bitte versuche es gleich noch einmal." } },
    }),
  );
  app.use("/api", csrfGuard, loadUser);
  app.use("/api/auth", authRouter);
  app.use("/api/catalog", catalogRouter);
  app.use("/api/calendar", calendarRouter);
  app.use("/api/bookings", bookingsRouter);
  app.use("/api/me", meRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/system", systemRouter);
  app.use("/api", (_req, _res, next) => next(new AppError(404, "NOT_FOUND", "Endpunkt nicht gefunden.")));

  // Optional: gebautes Frontend ausliefern (Ein-Container-Betrieb, z. B. für SharePoint-Einbettung)
  if (env.WEB_DIST_DIR && existsSync(env.WEB_DIST_DIR)) {
    const dist = path.resolve(env.WEB_DIST_DIR);
    app.use(express.static(dist, { index: false, maxAge: "1h" }));
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
  }

  const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
    if (err instanceof AppError) {
      return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
    }
    if (err?.type === "entity.parse.failed") {
      return res.status(400).json({ error: { code: "BAD_JSON", message: "Ungültiges JSON." } });
    }
    if (err?.type === "entity.too.large") {
      return res.status(413).json({ error: { code: "TOO_LARGE", message: "Die Anfrage ist zu groß." } });
    }
    logger.error({ err, path: req.path }, "Unerwarteter Fehler");
    res.status(500).json({ error: { code: "INTERNAL", message: "Es ist ein unerwarteter Fehler aufgetreten. Bitte versuche es erneut." } });
  };
  app.use(errorHandler);
  return app;
}
