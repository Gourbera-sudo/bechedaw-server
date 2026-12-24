import crypto from "node:crypto";
import { Router, type Request, type Response } from "express";
import { ObjectId, type Filter } from "mongodb";
import Stripe from "stripe";
import { z } from "zod";
import { env } from "../../config/env.js";
import {
  collections,
  maybeObjectId,
  type OrderDoc,
  type PaymentDoc,
} from "../../db/mongo.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import {
  ApiError,
  asyncHandler,
  escapeRegex,
  parsePagination,
  serialize,
} from "../../utils/http.js";
import { notify } from "../../utils/notify.js";

export const paymentsRouter = Router();
export const adminTransactionsRouter = Router();

const stripe = env.stripeSecretKey ? new Stripe(env.stripeSecretKey) : null;

function baseUrl(req: Request): string {
  return `${req.protocol}://${req.get("host")}`;
}

function generateTransactionId(): string {
  return `BCH-${Date.now()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

function stripeAmountCents(inrAmount: number): number {
  return Math.max(50, Math.round(inrAmount * env.inrToUsdRate * 100));
}

async function fulfillPayment(
  payment: PaymentDoc,
  order: OrderDoc,
  gatewayResponse: unknown,
): Promise<{ alreadyProcessed: boolean }> {
  const now = new Date();
  const existingPaid = await collections
    .payments()
    .findOne({ _id: payment._id, status: "paid" });
  if (existingPaid) return { alreadyProcessed: true };

  // A listing can only be sold once: reject a second successful payment.
  const otherPaidOrder = await collections.orders().findOne({
    listingId: order.listingId,
    paymentStatus: "paid",
    _id: { $ne: order._id },
  });
  if (otherPaidOrder) {
    await collections.payments().updateOne(
      { _id: payment._id },
      {
        $set: {
          status: "failed",
          gatewayResponse: { ...(gatewayResponse as object), error: "Listing already sold" },
        },
      },
    );
    throw new ApiError(409, "This listing has already been sold");
  }

  const paymentResult = await collections.payments().updateOne(
    { _id: payment._id, status: { $ne: "paid" } },
    { $set: { status: "paid", gatewayResponse } },
  );
  if (paymentResult.modifiedCount === 0) return { alreadyProcessed: true };

  await collections.orders().updateOne(
    { _id: order._id },
    { $set: { paymentStatus: "paid", status: "confirmed", updatedAt: now } },
  );
  await collections.listings().updateOne(
    { _id: order.listingId },
    { $set: { status: "sold", updatedAt: now } },
  );

  await Promise.all([
    notify(
      order.sellerId,
      "New paid order received",
      `You have a new order for "${order.listingTitle ?? "your listing"}". Prepare it for shipping.`,
      "order-paid",
      "/dashboard/seller/sales",
    ),
    notify(
      order.buyerId,
      "Payment successful",
      `Your payment for "${order.listingTitle ?? "your order"}" was successful. Order confirmed.`,
      "payment-success",
      `/dashboard/user/orders/${order._id}`,
    ),
  ]);

  return { alreadyProcessed: false };
}

type StripeCompletion =
  | { ok: true; orderId: string; alreadyProcessed: boolean }
  | { ok: false; reason: string; orderId?: string };

async function completeStripeCheckoutSession(
  session: Stripe.Checkout.Session,
): Promise<StripeCompletion> {
  const paymentId = maybeObjectId(session.metadata?.paymentId);
  const orderId = maybeObjectId(session.metadata?.orderId);
  if (!paymentId || !orderId) return { ok: false, reason: "invalid_session" };

  const [payment, order] = await Promise.all([
    collections.payments().findOne({ _id: paymentId }),
    collections.orders().findOne({ _id: orderId }),
  ]);
  if (!payment || !order || String(payment.orderId) !== String(orderId)) {
    return { ok: false, reason: "invalid_payment_record", orderId: String(orderId) };
  }
  if (session.payment_status !== "paid") {
    return { ok: false, reason: "payment_not_completed", orderId: String(orderId) };
  }
  if (session.amount_total !== stripeAmountCents(order.amount)) {
    await collections.payments().updateOne(
      { _id: payment._id },
      {
        $set: {
          status: "failed",
          gatewayResponse: { provider: "stripe", sessionId: session.id, error: "Amount mismatch" },
        },
      },
    );
    return { ok: false, reason: "amount_mismatch", orderId: String(orderId) };
  }
  if (order.status === "cancelled" || order.status === "refunded") {
    return { ok: false, reason: "order_not_payable", orderId: String(orderId) };
  }

  const result = await fulfillPayment(payment, order, {
    provider: "stripe",
    sessionId: session.id,
    paymentIntent: session.payment_intent,
    amountTotal: session.amount_total,
    currency: session.currency,
  });
  return { ok: true, orderId: String(orderId), alreadyProcessed: result.alreadyProcessed };
}

async function failStripeCheckoutSession(
  session: Stripe.Checkout.Session,
  reason: string,
): Promise<void> {
  const paymentId = maybeObjectId(session.metadata?.paymentId);
  if (!paymentId) return;
  const payment = await collections.payments().findOne({ _id: paymentId });
  if (!payment || payment.status !== "pending") return;

  const now = new Date();
  await collections.payments().updateOne(
    { _id: payment._id },
    {
      $set: {
        status: "failed",
        gatewayResponse: { provider: "stripe", sessionId: session.id, error: reason },
      },
    },
  );
  const order = await collections.orders().findOne({ _id: payment.orderId });
  if (!order || order.paymentStatus === "paid") return;

  await collections.orders().updateOne(
    { _id: order._id },
    { $set: { paymentStatus: "failed", updatedAt: now } },
  );
  await notify(
    order.buyerId,
    "Payment failed",
    `Your payment for "${order.listingTitle ?? "your order"}" did not complete. You can retry checkout.`,
    "payment-failed",
    `/dashboard/user/orders/${order._id}`,
  );
}

// ---------------- Stripe redirect callback (no bearer token) ----------------
paymentsRouter.get(
  "/stripe/callback",
  asyncHandler(async (req, res) => {
    const sessionId = typeof req.query.session_id === "string" ? req.query.session_id : "";
    const cancelRedirect = (reason: string, orderId?: string) =>
      res.redirect(
        `${env.clientUrl}/payment/cancel?reason=${encodeURIComponent(reason)}${
          orderId ? `&orderId=${encodeURIComponent(orderId)}` : ""
        }`,
      );

    if (!sessionId || !stripe) return cancelRedirect("payment_not_configured");

    try {
      const session = await stripe.checkout.sessions.retrieve(sessionId);
      const result = await completeStripeCheckoutSession(session);
      if (!result.ok) return cancelRedirect(result.reason, result.orderId);

      res.redirect(
        `${env.clientUrl}/payment/success?orderId=${encodeURIComponent(result.orderId)}`,
      );
    } catch (error) {
      if (error instanceof ApiError) {
        return res.redirect(
          `${env.clientUrl}/payment/cancel?reason=${encodeURIComponent(error.message)}`,
        );
      }
      console.error("[stripe callback]", error);
      return cancelRedirect("verification_failed");
    }
  }),
);

// ---------------- Stripe webhook (raw body, signature verified) ----------------
export const stripeWebhookHandler = asyncHandler(async (req: Request, res: Response) => {
  if (!stripe) throw new ApiError(503, "Stripe is not configured");
  if (!env.stripeWebhookSecret) {
    throw new ApiError(503, "Stripe webhook secret is not configured");
  }
  const signature = req.headers["stripe-signature"];
  if (typeof signature !== "string" || !signature) {
    throw new ApiError(400, "Missing Stripe signature");
  }
  const rawBody = Buffer.isBuffer(req.body)
    ? req.body
    : Buffer.from(typeof req.body === "string" ? req.body : "");

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, env.stripeWebhookSecret);
  } catch {
    throw new ApiError(400, "Invalid Stripe webhook signature");
  }

  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.payment_status === "paid") {
        const result = await completeStripeCheckoutSession(session);
        if (!result.ok) {
          console.warn(`[stripe webhook] session ${session.id} not completed: ${result.reason}`);
        }
      }
      break;
    }
    case "checkout.session.async_payment_failed":
      await failStripeCheckoutSession(event.data.object as Stripe.Checkout.Session, "async_payment_failed");
      break;
    case "checkout.session.expired":
      await failStripeCheckoutSession(event.data.object as Stripe.Checkout.Session, "checkout_session_expired");
      break;
    default:
      break;
  }

  res.json({ received: true });
});

paymentsRouter.use(requireAuth);

const initiateSchema = z.object({ orderId: z.string().min(1, "Order id is required") });

paymentsRouter.post(
  "/initiate",
  asyncHandler(async (req, res) => {
    const body = initiateSchema.parse(req.body ?? {});
    const orderId = maybeObjectId(body.orderId);
    if (!orderId) throw new ApiError(400, "Invalid order id");
    const buyerId = maybeObjectId(req.user!.id)!;

    const order = await collections.orders().findOne({ _id: orderId, buyerId });
    if (!order) throw new ApiError(404, "Order not found");
    if (order.status === "cancelled" || order.status === "refunded") {
      throw new ApiError(400, "Cancelled or refunded orders cannot be paid");
    }
    if (order.paymentStatus === "paid") {
      throw new ApiError(409, "This order has already been paid");
    }
    if (order.paymentMethod === "cod") {
      throw new ApiError(
        400,
        "This order is set to Cash on Delivery and cannot be paid online",
      );
    }
    const alreadyPaid = await collections.payments().findOne({
      orderId,
      status: "paid",
    });
    if (alreadyPaid) throw new ApiError(409, "This order has already been paid");

    const listing = await collections.listings().findOne({ _id: order.listingId });
    if (!listing || listing.isDeleted || listing.status === "sold") {
      throw new ApiError(400, "This listing is no longer available");
    }
    const soldOrder = await collections.orders().findOne({
      listingId: order.listingId,
      paymentStatus: "paid",
      _id: { $ne: orderId },
    });
    if (soldOrder) throw new ApiError(409, "This listing has already been sold");

    const now = new Date();
    const transactionId = generateTransactionId();
    const method = stripe ? "stripe" : "sandbox";
    const paymentId = new ObjectId();
    const paymentDoc: PaymentDoc = {
      _id: paymentId,
      orderId,
      transactionId,
      amount: order.amount, // server-side amount, never from the client
      method,
      status: "pending",
      gatewayResponse: null,
      createdAt: now,
    };
    await collections.payments().insertOne(paymentDoc);

    if (stripe) {
      try {
        const session = await stripe.checkout.sessions.create({
          mode: "payment",
          customer_email: req.user!.email,
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: env.stripeCurrency,
                unit_amount: stripeAmountCents(order.amount),
                product_data: {
                  name: `Bechedaw order: ${order.listingTitle ?? "Pre-owned item"}`,
                  description: `Order ${String(order._id)} • INR ${order.amount}`,
                },
              },
            },
          ],
          metadata: {
            orderId: String(orderId),
            paymentId: String(paymentId),
            transactionId,
          },
          success_url: `${baseUrl(req)}/api/payments/stripe/callback?session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${env.clientUrl}/payment/cancel?orderId=${String(orderId)}`,
        });
        const gatewayResponse = {
          provider: "stripe",
          sessionId: session.id,
          url: session.url,
        };
        await collections.payments().updateOne(
          { _id: paymentId },
          { $set: { gatewayResponse } },
        );
        res.status(201).json({
          success: true,
          data: {
            orderId: String(orderId),
            paymentId: String(paymentId),
            transactionId,
            provider: "stripe",
            checkoutUrl: session.url,
          },
        });
      } catch (error) {
        await collections.payments().updateOne(
          { _id: paymentId },
          {
            $set: {
              status: "failed",
              gatewayResponse: { provider: "stripe", error: "Session creation failed" },
            },
          },
        );
        console.error("[stripe session]", error);
        throw new ApiError(502, "Payment gateway is unavailable. Please try again.");
      }
      return;
    }

    // Sandbox gateway mode (used when Stripe keys are not configured).
    await collections.payments().updateOne(
      { _id: paymentId },
      { $set: { gatewayResponse: { provider: "sandbox" } } },
    );
    res.status(201).json({
      success: true,
      data: {
        orderId: String(orderId),
        paymentId: String(paymentId),
        transactionId,
        provider: "sandbox",
        checkoutUrl: `${env.clientUrl}/payment/demo?paymentId=${String(paymentId)}`,
      },
    });
  }),
);

const sandboxCompleteSchema = z.object({
  paymentId: z.string().min(1),
  outcome: z.enum(["success", "failed"]),
});

paymentsRouter.post(
  "/sandbox/complete",
  asyncHandler(async (req, res) => {
    if (stripe) {
      throw new ApiError(400, "Sandbox payments are disabled because Stripe is configured");
    }
    const body = sandboxCompleteSchema.parse(req.body ?? {});
    const paymentId = maybeObjectId(body.paymentId);
    if (!paymentId) throw new ApiError(400, "Invalid payment id");
    const payment = await collections.payments().findOne({ _id: paymentId });
    if (!payment) throw new ApiError(404, "Payment not found");
    if (payment.method !== "sandbox") {
      throw new ApiError(400, "This payment is not a sandbox payment");
    }
    const order = await collections.orders().findOne({ _id: payment.orderId });
    if (!order) throw new ApiError(404, "Order not found");
    if (String(order.buyerId) !== req.user!.id) {
      throw new ApiError(403, "You cannot complete payment for this order");
    }
    if (payment.status === "paid") {
      res.json({
        success: true,
        message: "Payment already completed",
        data: { orderId: String(order._id), orderStatus: "confirmed" },
      });
      return;
    }
    if (payment.status === "refunded") {
      throw new ApiError(400, "Refunded payments cannot be completed");
    }
    if (order.status === "cancelled" || order.status === "refunded") {
      throw new ApiError(400, "Cancelled orders cannot be paid");
    }
    if (order.paymentStatus === "paid") {
      throw new ApiError(409, "This order has already been paid");
    }

    if (body.outcome === "failed") {
      const now = new Date();
      await collections.payments().updateOne(
        { _id: paymentId },
        { $set: { status: "failed", gatewayResponse: { provider: "sandbox", outcome: "failed" } } },
      );
      await collections.orders().updateOne(
        { _id: order._id },
        { $set: { paymentStatus: "failed", updatedAt: now } },
      );
      await notify(
        order.buyerId,
        "Payment failed",
        `Your sandbox payment for "${order.listingTitle ?? "your order"}" failed. You can retry checkout.`,
        "payment-failed",
        `/dashboard/user/orders/${order._id}`,
      );
      res.json({
        success: true,
        message: "Payment marked as failed",
        data: { orderId: String(order._id), orderStatus: "pending" },
      });
      return;
    }

    await fulfillPayment(payment, order, {
      provider: "sandbox",
      outcome: "success",
      amount: order.amount,
    });
    res.json({
      success: true,
      message: "Payment successful",
      data: { orderId: String(order._id), orderStatus: "confirmed" },
    });
  }),
);

paymentsRouter.get(
  "/mine",
  asyncHandler(async (req, res) => {
    const userId = maybeObjectId(req.user!.id)!;
    const orders = await collections
      .orders()
      .find({ $or: [{ buyerId: userId }, { sellerId: userId }] })
      .project<{ _id: ObjectId }>({ _id: 1 })
      .toArray();
    const payments = await collections
      .payments()
      .find({ orderId: { $in: orders.map((o) => o._id) } })
      .sort({ createdAt: -1 })
      .limit(50)
      .toArray();
    res.json({
      success: true,
      data: payments.map((p) => serialize(p as unknown as Record<string, unknown>)),
    });
  }),
);

// ---------------- Admin transactions ----------------
adminTransactionsRouter.use(requireAuth, requireRole("admin"));

adminTransactionsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const query = req.query as Record<string, unknown>;
    const filter: Filter<PaymentDoc> = {};
    const and: Filter<PaymentDoc>[] = [];
    if (typeof query.search === "string" && query.search.trim()) {
      const raw = query.search.trim();
      const regex = new RegExp(escapeRegex(raw), "i");
      const searchOr: Filter<PaymentDoc>[] = [{ transactionId: regex }];
      const orderSearchId = maybeObjectId(raw);
      if (orderSearchId) searchOr.push({ orderId: orderSearchId });
      and.push({ $or: searchOr } as Filter<PaymentDoc>);
    }
    if (typeof query.status === "string" && query.status) {
      and.push({ status: query.status as PaymentDoc["status"] });
    }
    if (typeof query.method === "string" && query.method) {
      and.push({ method: query.method });
    }
    if (and.length) filter.$and = and;

    const { page, limit, skip } = parsePagination(query, 12);
    const [payments, total] = await Promise.all([
      collections
        .payments()
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .toArray(),
      collections.payments().countDocuments(filter),
    ]);

    const orderIds = [...new Set(payments.map((p) => String(p.orderId)))].map(
      (id) => maybeObjectId(id)!,
    );
    const orders = await collections
      .orders()
      .find({ _id: { $in: orderIds } })
      .toArray();
    const orderMap = new Map(orders.map((o) => [String(o._id), o]));
    const userIds = [
      ...new Set(orders.flatMap((o) => [String(o.buyerId), String(o.sellerId)])),
    ].map((id) => maybeObjectId(id)!);
    const users = await collections
      .users()
      .find({ _id: { $in: userIds } })
      .toArray();
    const userMap = new Map(users.map((u) => [String(u._id), u]));

    const items = payments.map((payment) => {
      const order = orderMap.get(String(payment.orderId));
      const buyer = order ? userMap.get(String(order.buyerId)) : undefined;
      const seller = order ? userMap.get(String(order.sellerId)) : undefined;
      return {
        ...(serialize(payment as unknown as Record<string, unknown>) as Record<string, any>),
        orderId: String(payment.orderId),
        order: order
          ? {
              id: String(order._id),
              status: order.status,
              paymentStatus: order.paymentStatus,
              listingTitle: order.listingTitle ?? "Listing",
              buyer: buyer
                ? { id: String(buyer._id), name: buyer.name, email: buyer.email }
                : null,
              seller: seller
                ? {
                    id: String(seller._id),
                    name: seller.name,
                    businessName: seller.businessName ?? null,
                    email: seller.email,
                  }
                : null,
            }
          : null,
      };
    });

    const totalPages = Math.ceil(total / limit);
    res.json({
      success: true,
      data: {
        items,
        pagination: {
          page,
          limit,
          total,
          totalPages,
          hasNextPage: page < totalPages,
          hasPrevPage: page > 1,
        },
      },
    });
  }),
);
