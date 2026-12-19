import express from "express";
import cors from "cors";
import { env } from "./config/env.js";
import { errorHandler, notFoundHandler } from "./middleware/error.js";
import { notificationsRouter } from "./modules/notifications/routes.js";
import {
  adminCategoriesRouter,
  categoriesRouter,
} from "./modules/categories/routes.js";
import {
  adminSellerApplicationsRouter,
  sellerApplicationsRouter,
} from "./modules/sellerApplications/routes.js";
import {
  adminListingsRouter,
  listingsRouter,
  sellerListingsRouter,
} from "./modules/listings/routes.js";
import { usersRouter } from "./modules/users/routes.js";

export function createApp() {
  const app = express();

  app.use(
    cors({
      origin: [env.clientUrl, "http://localhost:3000", "http://127.0.0.1:3000"],
      credentials: true,
    }),
  );
  app.use(express.json({ limit: "6mb" }));

  app.get("/", (_req, res) => {
    res.json({ success: true, message: "Bechedaw API is running", service: "bechedaw-server" });
  });

  app.get("/api/health", (_req, res) => {
    res.json({
      success: true,
      status: "ok",
      environment: env.nodeEnv,
      paymentProvider: env.stripeSecretKey ? "stripe" : "sandbox",
      aiProvider: env.geminiApiKey ? "gemini" : "local",
    });
  });

  app.use("/api/notifications", notificationsRouter);
  app.use("/api/users", usersRouter);
  app.use("/api/categories", categoriesRouter);
  app.use("/api/listings", listingsRouter);
  app.use("/api/seller/listings", sellerListingsRouter);
  app.use("/api/seller-applications", sellerApplicationsRouter);
  app.use("/api/admin/categories", adminCategoriesRouter);
  app.use("/api/admin/listings", adminListingsRouter);
  app.use("/api/admin/seller-applications", adminSellerApplicationsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
