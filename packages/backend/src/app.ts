import express, { type Express } from "express";

/**
 * Minimal Express application for Phase 1.
 * The health endpoint is the deployment smoke test used by judges and CI.
 */
export function createApp(): Express {
  const app = express();
  app.use(express.json());

  app.get("/api/health", (_req, res) => {
    res.status(200).json({
      status: "ok",
      app: "deadnet",
      phase: 1,
    });
  });

  return app;
}
