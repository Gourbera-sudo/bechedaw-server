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
import {
  adminOrdersRouter,
  ordersRouter,
  sellerOrdersRouter,
} from "./modules/orders/routes.js";
import {
  adminTransactionsRouter,
  paymentsRouter,
  stripeWebhookHandler,
} from "./modules/payments/routes.js";
import {
  adminReviewsRouter,
  reviewsRouter,
} from "./modules/reviews/routes.js";
import {
  adminSellersRouter,
  adminUsersRouter,
} from "./modules/admin/routes.js";
import { statsRouter } from "./modules/analytics/routes.js";
import { aiRouter } from "./modules/ai/routes.js";
import { usersRouter } from "./modules/users/routes.js";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);

  const allowedOrigins = new Set([
    env.clientUrl,
    "http://localhost:3000",
    "http://127.0.0.1:3000",
  ]);
  app.use(
    cors({
      origin: (origin, callback) => {
        if (
          !origin ||
          allowedOrigins.has(origin) ||
          /^https:\/\/bechedaw-client[a-z0-9-]*\.vercel\.app$/.test(origin)
        ) {
          callback(null, true);
          return;
        }
        callback(null, false);
      },
      credentials: true,
    }),
  );
  // Stripe webhooks need the raw request body for signature verification.
  app.post(
    "/api/payments/stripe/webhook",
    express.raw({ type: "application/json" }),
    stripeWebhookHandler,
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
  app.use("/api/orders", ordersRouter);
  app.use("/api/payments", paymentsRouter);
  app.use("/api/reviews", reviewsRouter);
  app.use("/api/stats", statsRouter);
  app.use("/api/ai", aiRouter);
  app.use("/api/seller/orders", sellerOrdersRouter);
  app.use("/api/seller-applications", sellerApplicationsRouter);
  app.use("/api/admin/categories", adminCategoriesRouter);
  app.use("/api/admin/listings", adminListingsRouter);
  app.use("/api/admin/orders", adminOrdersRouter);
  app.use("/api/admin/transactions", adminTransactionsRouter);
  app.use("/api/admin/reviews", adminReviewsRouter);
  app.use("/api/admin/users", adminUsersRouter);
  app.use("/api/admin/sellers", adminSellersRouter);
  app.use("/api/admin/seller-applications", adminSellerApplicationsRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

export const app = createApp();


