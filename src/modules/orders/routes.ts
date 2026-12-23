import { Router } from "express";
import { ObjectId, type Filter } from "mongodb";
import { z } from "zod";
import {
  collections,
  maybeObjectId,
  type OrderDoc,
} from "../../db/mongo.js";
import {
  requireApprovedSeller,
  requireAuth,
  requireRole,
} from "../../middleware/auth.js";
import { enrichOrders } from "../../services/enrich.js";
import {
  ApiError,
  asyncHandler,
  escapeRegex,
  parsePagination,
  serialize,
} from "../../utils/http.js";
import { notify } from "../../utils/notify.js";

export const ordersRouter = Router();
export const sellerOrdersRouter = Router();
export const adminOrdersRouter = Router();

const createOrderSchema = z.object({
  listingId: z.string().min(1, "Listing is required"),
  shippingAddress: z
    .string()
    .trim()
    .min(10, "Shipping address must be at least 10 characters")
    .max(400),
});

ordersRouter.use(requireAuth);

ordersRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const buyerId = maybeObjectId(req.user!.id)!;
    const filter: Filter<OrderDoc> = { buyerId };
    if (typeof req.query.status === "string" && req.query.status) {
      filter.status = req.query.status as OrderDoc["status"];
    }
    const orders = await collections
      .orders()
      .find(filter)
      .sort({ createdAt: -1 })
      .toArray();
    res.json({ success: true, data: await enrichOrders(orders) });
  }),
);

ordersRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const body = createOrderSchema.parse(req.body ?? {});
    const listingId = maybeObjectId(body.listingId);
    if (!listingId) throw new ApiError(400, "Invalid listing id");
    const buyerId = maybeObjectId(req.user!.id)!;
    const listing = await collections.listings().findOne({ _id: listingId });
    if (!listing || listing.isDeleted || listing.status !== "approved") {
      throw new ApiError(400, "This listing is no longer available");
    }
    if (String(listing.sellerId) === String(buyerId)) {
      throw new ApiError(400, "You cannot buy your own listing");
    }

    const existing = await collections.orders().findOne({
      buyerId,
      listingId,
      status: "pending",
      paymentStatus: "unpaid",
    });
    if (existing) {
      await collections.orders().updateOne(
        { _id: existing._id },
        { $set: { shippingAddress: body.shippingAddress, updatedAt: new Date() } },
      );
      res.json({
        success: true,
        message: "Order resumed",
        data: serialize({ ...existing, shippingAddress: body.shippingAddress } as unknown as Record<string, unknown>),
      });
      return;
    }

    const paidOrder = await collections.orders().findOne({
      listingId,
      paymentStatus: "paid",
    });
    if (paidOrder) throw new ApiError(409, "This listing has already been sold");

    const [buyer, seller] = await Promise.all([
      collections.users().findOne({ _id: buyerId }),
      collections.users().findOne({ _id: listing.sellerId }),
    ]);
    const now = new Date();
    const doc: OrderDoc = {
      _id: new ObjectId(),
      buyerId,
      sellerId: listing.sellerId,
      listingId,
      amount: listing.price, // always take the price from the database
      status: "pending",
      paymentStatus: "unpaid",
      shippingAddress: body.shippingAddress,
      listingTitle: listing.title,
      listingImage: listing.images?.[0],
      buyerName: buyer?.name,
      sellerName: seller?.businessName ?? seller?.name,
      createdAt: now,
      updatedAt: now,
    };
    await collections.orders().insertOne(doc);
    res.status(201).json({
      success: true,
      message: "Order created. Continue to payment.",
      data: serialize(doc as unknown as Record<string, unknown>),
    });
  }),
);

ordersRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid order id");
    const order = await collections.orders().findOne({ _id: id });
    if (!order) throw new ApiError(404, "Order not found");
    const userId = req.user!.id;
    const allowed =
      String(order.buyerId) === userId ||
      String(order.sellerId) === userId ||
      req.user!.role === "admin";
    if (!allowed) throw new ApiError(403, "You cannot view this order");
    const [enriched] = await enrichOrders([order]);
    res.json({ success: true, data: enriched });
  }),
);

ordersRouter.patch(
  "/:id/cancel",
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid order id");
    const buyerId = maybeObjectId(req.user!.id)!;
    const order = await collections.orders().findOne({ _id: id, buyerId });
    if (!order) throw new ApiError(404, "Order not found");
    if (order.status === "cancelled" || order.status === "refunded") {
      throw new ApiError(400, "This order is already cancelled");
    }
    if (order.paymentStatus === "paid") {
      throw new ApiError(400, "Paid orders can only be cancelled through an admin refund");
    }
    if (order.status === "delivered" || order.status === "shipped") {
      throw new ApiError(400, "This order can no longer be cancelled");
    }
    const now = new Date();
    await collections.orders().updateOne(
      { _id: id },
      { $set: { status: "cancelled", updatedAt: now } },
    );
    // Close any unpaid payment attempts so they cannot be completed after cancellation.
    await collections.payments().updateMany(
      { orderId: id, status: "pending" },
      { $set: { status: "failed" } },
    );
    res.json({ success: true, message: "Order cancelled" });
  }),
);

ordersRouter.patch(
  "/:id/deliver",
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid order id");
    const order = await collections.orders().findOne({ _id: id });
    if (!order) throw new ApiError(404, "Order not found");
    const userId = req.user!.id;
    const isBuyer = String(order.buyerId) === userId;
    const isSeller = String(order.sellerId) === userId;
    if (!isBuyer && !isSeller) throw new ApiError(403, "Not allowed for this order");
    if (order.status !== "shipped") {
      throw new ApiError(400, "Only shipped orders can be marked as delivered");
    }
    await collections.orders().updateOne(
      { _id: id },
      { $set: { status: "delivered", updatedAt: new Date() } },
    );
    if (isSeller) {
      await notify(
        order.buyerId,
        "Order delivered",
        `Your order for "${order.listingTitle ?? "your item"}" has been marked delivered. You can now leave a review.`,
        "order-delivered",
        `/dashboard/user/orders/${id}`,
      );
    } else {
      await notify(
        order.sellerId,
        "Order delivered",
        `The buyer confirmed delivery for "${order.listingTitle ?? "your item"}".`,
        "order-delivered",
        `/dashboard/seller/sales`,
      );
    }
    res.json({ success: true, message: "Order marked as delivered" });
  }),
);

// ---------------- Seller order management ----------------
sellerOrdersRouter.use(requireAuth, requireApprovedSeller);

sellerOrdersRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const sellerId = maybeObjectId(req.user!.id)!;
    const filter: Filter<OrderDoc> = { sellerId };
    if (typeof req.query.status === "string" && req.query.status) {
      filter.status = req.query.status as OrderDoc["status"];
    }
    const orders = await collections
      .orders()
      .find(filter)
      .sort({ createdAt: -1 })
      .toArray();
    res.json({ success: true, data: await enrichOrders(orders) });
  }),
);

sellerOrdersRouter.patch(
  "/:id/ship",
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid order id");
    const sellerId = maybeObjectId(req.user!.id)!;
    const order = await collections.orders().findOne({ _id: id, sellerId });
    if (!order) throw new ApiError(404, "Order not found");
    if (order.paymentStatus !== "paid") {
      throw new ApiError(400, "Only paid orders can be shipped");
    }
    if (order.status !== "confirmed") {
      throw new ApiError(400, "Only confirmed orders can be marked as shipped");
    }
    await collections.orders().updateOne(
      { _id: id },
      { $set: { status: "shipped", updatedAt: new Date() } },
    );
    await notify(
      order.buyerId,
      "Order shipped",
      `Your order for "${order.listingTitle ?? "your item"}" has been shipped.`,
      "order-shipped",
      `/dashboard/user/orders/${id}`,
    );
    res.json({ success: true, message: "Order marked as shipped" });
  }),
);

// ---------------- Admin order management ----------------
adminOrdersRouter.use(requireAuth, requireRole("admin"));

adminOrdersRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const query = req.query as Record<string, unknown>;
    const filter: Filter<OrderDoc> = {};
    const and: Filter<OrderDoc>[] = [];

    if (typeof query.search === "string" && query.search.trim()) {
      const raw = query.search.trim();
      const searchId = maybeObjectId(raw);
      const regex = new RegExp(escapeRegex(raw), "i");
      const users = await collections
        .users()
        .find({ $or: [{ name: regex }, { email: regex }] })
        .project<{ _id: ObjectId }>({ _id: 1 })
        .toArray();
      const userIds = users.map((u) => u._id);
      const searchOr: Filter<OrderDoc>[] = [
        { buyerId: { $in: userIds } },
        { sellerId: { $in: userIds } },
        { listingTitle: regex },
      ];
      if (searchId) searchOr.push({ _id: searchId });
      and.push({ $or: searchOr } as Filter<OrderDoc>);
    }
    if (typeof query.status === "string" && query.status) {
      and.push({ status: query.status as OrderDoc["status"] });
    }
    if (typeof query.paymentStatus === "string" && query.paymentStatus) {
      and.push({ paymentStatus: query.paymentStatus as OrderDoc["paymentStatus"] });
    }
    if (typeof query.dateFrom === "string" && query.dateFrom) {
      const from = new Date(query.dateFrom);
      if (!Number.isNaN(from.getTime())) {
        and.push({ createdAt: { $gte: from } });
      }
    }
    if (typeof query.dateTo === "string" && query.dateTo) {
      const to = new Date(query.dateTo);
      if (!Number.isNaN(to.getTime())) {
        to.setHours(23, 59, 59, 999);
        and.push({ createdAt: { ...(and.find((f) => f.createdAt)?.createdAt as object), $lte: to } } as Filter<OrderDoc>);
      }
    }
    if (and.length) filter.$and = and;

    const { page, limit, skip } = parsePagination(query, 12);
    const [orders, total] = await Promise.all([
      collections
        .orders()
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .toArray(),
      collections.orders().countDocuments(filter),
    ]);
    const totalPages = Math.ceil(total / limit);
    res.json({
      success: true,
      data: {
        items: await enrichOrders(orders),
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

adminOrdersRouter.patch(
  "/:id/refund",
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid order id");
    const order = await collections.orders().findOne({ _id: id });
    if (!order) throw new ApiError(404, "Order not found");
    if (order.paymentStatus !== "paid") {
      throw new ApiError(400, "Only paid orders can be refunded");
    }
    const now = new Date();
    await collections.orders().updateOne(
      { _id: id },
      { $set: { status: "refunded", paymentStatus: "refunded", updatedAt: now } },
    );
    await collections.payments().updateMany(
      { orderId: id, status: "paid" },
      { $set: { status: "refunded" } },
    );
    const otherPaidOrder = await collections.orders().findOne({
      listingId: order.listingId,
      paymentStatus: "paid",
      _id: { $ne: id },
    });
    if (!otherPaidOrder) {
      await collections.listings().updateOne(
        { _id: order.listingId, isDeleted: { $ne: true } },
        { $set: { status: "approved", updatedAt: now } },
      );
    }
    await Promise.all([
      notify(
        order.buyerId,
        "Refund processed",
        `Your payment for "${order.listingTitle ?? "your order"}" was refunded.`,
        "order-refunded",
        `/dashboard/user/orders/${id}`,
      ),
      notify(
        order.sellerId,
        "Order refunded",
        `Order for "${order.listingTitle ?? "your item"}" was refunded by an admin.`,
        "order-refunded",
        "/dashboard/seller/sales",
      ),
    ]);
    res.json({ success: true, message: "Order refunded successfully" });
  }),
);
