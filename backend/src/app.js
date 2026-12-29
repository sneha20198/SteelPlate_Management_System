import cors from "cors";
import express from "express";
import "./models/index.js";
import { corsOptions } from "./config/cors.js";
import { errorHandler, notFoundHandler } from "./middleware/errorMiddleware.js";
import { securityHeaders, simpleRateLimit } from "./middleware/securityMiddleware.js";
import authRoutes from "./routes/authRoutes.js";
import hrRoutes from "./routes/hrRoutes.js";
import bookingRoutes from "./routes/bookingRoutes.js";

export function createApp() {
  const app = express();

  app.use(cors(corsOptions));
  app.use(express.json());
  app.use(securityHeaders);
  app.use(simpleRateLimit());

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", service: "canteen-backend" });
  });

  app.use("/public", express.static("public"));

  app.use("/api/auth", authRoutes);
  app.use("/api/hr", hrRoutes);
  app.use("/api", bookingRoutes);
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
