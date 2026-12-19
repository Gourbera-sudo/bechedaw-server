import { Router } from "express";
import { ObjectId, type Filter } from "mongodb";
import { z } from "zod";
import {
  collections,
  maybeObjectId,
  type UserDoc,
} from "../../db/mongo.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { enrichListings, enrichOrders } from "../../services/enrich.js";
import {
  ApiError,
  asyncHandler,
  escapeRegex,
  serialize,
} from "../../utils/http.js";
import { notify } from "../../utils/notify.js";

export const adminUsersRouter = Router();
export const adminSellersRouter = Router();

adminUsersRouter.use(requireAuth, requireRole("admin"));
adminSellersRouter.use(requireAuth, requireRole("admin"));

const banSchema = z.object({ banned: z.boolean() });
const suspendSchema = z.object({ suspended: z.boolean() });

function cleanUser(user: UserDoc) {
  const safe = serialize(user as unknown as Record<string, unknown>) as Record<string, any>;
  delete safe.emailVerified;
  delete safe.password;
  return safe;
}

adminUsersRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const query = req.query as Record<string, unknown>;
    const filter: Filter<UserDoc> = {};
    const role = typeof query.role === "string" ? query.role : "user";
    if (role !== "all") {
      if (!["user", "seller", "admin"].includes(role)) {
        throw new ApiError(400, "Invalid role filter");
      }
      filter.role = role as UserDoc["role"];
    }
    if (typeof query.search === "string" && query.search.trim()) {
      const regex = new RegExp(escapeRegex(query.search.trim()), "i");
      filter.$or = [{ name: regex }, { email: regex }];
    }
    const users = await collections.users().find(filter).sort({ createdAt: -1 }).toArray();
    const userIds = users.map((u) => u._id);
    const orderCounts = await collections
      .orders()
      .aggregate([
        { $match: { buyerId: { $in: userIds } } },
        { $group: { _id: "$buyerId", count: { $sum: 1 }, spent: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0] } } } },
      ])
      .toArray();
    const countMap = new Map(orderCounts.map((c) => [String(c._id), c]));
    res.json({
      success: true,
      data: users.map((user) => {
        const stats = countMap.get(String(user._id));
        return {
          ...cleanUser(user),
          orderCount: stats?.count ?? 0,
          totalSpent: stats?.spent ?? 0,
        };
      }),
    });
  }),
);

adminUsersRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid user id");
    const user = await collections.users().findOne({ _id: id });
    if (!user) throw new ApiError(404, "User not found");
    const orders = await collections
      .orders()
      .find({ $or: [{ buyerId: id }, { sellerId: id }] })
      .sort({ createdAt: -1 })
      .limit(25)
      .toArray();
    res.json({
      success: true,
      data: {
        user: cleanUser(user),
        orders: await enrichOrders(orders),
      },
    });
  }),
);

adminUsersRouter.patch(
  "/:id/ban",
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid user id");
    const { banned } = banSchema.parse(req.body ?? {});
    const user = await collections.users().findOne({ _id: id });
    if (!user) throw new ApiError(404, "User not found");
    if (user.role === "admin") throw new ApiError(400, "Admin accounts cannot be banned");
    await collections.users().updateOne(
      { _id: id },
      { $set: { isBanned: banned, updatedAt: new Date() } },
    );
    if (!banned) {
      await notify(
        id,
        "Account reinstated",
        "Your account has been reinstated. Welcome back to Bechedaw.",
        "account-reinstated",
        "/",
      );
    }
    res.json({
      success: true,
      message: banned ? "User banned successfully" : "User unbanned successfully",
    });
  }),
);

adminUsersRouter.post(
  "/:id/promote",
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid user id");
    const user = await collections.users().findOne({ _id: id });
    if (!user) throw new ApiError(404, "User not found");
    if (user.role === "admin") throw new ApiError(400, "Admin accounts cannot be promoted");
    if (user.role === "seller" && user.sellerStatus === "approved") {
      throw new ApiError(400, "This account is already an approved seller");
    }
    const now = new Date();
    await collections.users().updateOne(
      { _id: id },
      {
        $set: {
          role: "seller",
          sellerStatus: "approved",
          isSuspended: false,
          updatedAt: now,
        },
      },
    );
    await collections.sellerApplications().updateMany(
      { userId: id, status: "pending" },
      { $set: { status: "approved", reviewedBy: maybeObjectId(req.user!.id), reviewedAt: now } },
    );
    await notify(
      id,
      "You are now a seller",
      "An admin promoted your account to an approved seller. Start listing items from your seller dashboard.",
      "seller-promoted",
      "/dashboard/seller",
    );
    res.json({ success: true, message: "User promoted to approved seller" });
  }),
);

// ---------------- Manage Sellers ----------------
adminSellersRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const query = req.query as Record<string, unknown>;
    const filter: Filter<UserDoc> = {
      $or: [
        { role: "seller" },
        { sellerStatus: { $in: ["pending", "approved", "rejected"] } },
      ],
    };
    const status = typeof query.status === "string" ? query.status : "";
    if (status && ["pending", "approved", "rejected"].includes(status)) {
      filter.sellerStatus = status as UserDoc["sellerStatus"];
    }
    if (typeof query.search === "string" && query.search.trim()) {
      const regex = new RegExp(escapeRegex(query.search.trim()), "i");
      filter.$and = [
        {
          $or: [
            { name: regex },
            { email: regex },
            { businessName: regex },
          ],
        },
      ] as Filter<UserDoc>[];
    }
    const sellers = await collections.users().find(filter).sort({ updatedAt: -1 }).toArray();
    const sellerIds = sellers.map((s) => s._id);
    const [listingStats, salesStats] = await Promise.all([
      collections
        .listings()
        .aggregate([
          { $match: { sellerId: { $in: sellerIds }, isDeleted: { $ne: true } } },
          { $group: { _id: "$sellerId", listings: { $sum: 1 }, approved: { $sum: { $cond: [{ $eq: ["$status", "approved"] }, 1, 0] } }, sold: { $sum: { $cond: [{ $eq: ["$status", "sold"] }, 1, 0] } } } },
        ])
        .toArray(),
      collections
        .orders()
        .aggregate([
          { $match: { sellerId: { $in: sellerIds } } },
          {
            $group: {
              _id: "$sellerId",
              orders: { $sum: 1 },
              revenue: {
                $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0] },
              },
            },
          },
        ])
        .toArray(),
    ]);
    const listingMap = new Map(listingStats.map((s) => [String(s._id), s]));
    const salesMap = new Map(salesStats.map((s) => [String(s._id), s]));
    res.json({
      success: true,
      data: sellers.map((seller) => {
        const l = listingMap.get(String(seller._id));
        const s = salesMap.get(String(seller._id));
        return {
          ...cleanUser(seller),
          listings: l?.listings ?? 0,
          approvedListings: l?.approved ?? 0,
          soldListings: l?.sold ?? 0,
          orders: s?.orders ?? 0,
          revenue: s?.revenue ?? 0,
        };
      }),
    });
  }),
);

adminSellersRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid seller id");
    const seller = await collections.users().findOne({ _id: id });
    if (!seller) throw new ApiError(404, "Seller not found");
    const [listings, orders, application] = await Promise.all([
      collections.listings().find({ sellerId: id }).sort({ createdAt: -1 }).toArray(),
      collections.orders().find({ sellerId: id }).sort({ createdAt: -1 }).limit(30).toArray(),
      collections
        .sellerApplications()
        .find({ userId: id })
        .sort({ createdAt: -1 })
        .limit(1)
        .next(),
    ]);
    const paidOrders = orders.filter((o) => o.paymentStatus === "paid");
    res.json({
      success: true,
      data: {
        seller: cleanUser(seller),
        application: application
          ? serialize(application as unknown as Record<string, unknown>)
          : null,
        listings: await enrichListings(listings),
        sales: await enrichOrders(orders),
        stats: {
          totalListings: listings.length,
          approvedListings: listings.filter((l) => l.status === "approved").length,
          soldListings: listings.filter((l) => l.status === "sold").length,
          totalOrders: orders.length,
          revenue: paidOrders.reduce((sum, o) => sum + o.amount, 0),
        },
      },
    });
  }),
);

adminSellersRouter.patch(
  "/:id/suspend",
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid seller id");
    const { suspended } = suspendSchema.parse(req.body ?? {});
    const seller = await collections.users().findOne({ _id: id });
    if (!seller) throw new ApiError(404, "Seller not found");
    if (seller.role !== "seller") throw new ApiError(400, "This account is not a seller");
    await collections.users().updateOne(
      { _id: id },
      { $set: { isSuspended: suspended, updatedAt: new Date() } },
    );
    if (suspended) {
      await notify(
        id,
        "Seller account suspended",
        "Your seller account has been suspended by an administrator. Contact support for details.",
        "seller-suspended",
        "/dashboard/seller",
      );
    }
    res.json({
      success: true,
      message: suspended ? "Seller suspended" : "Seller reinstated",
    });
  }),
);

adminSellersRouter.patch(
  "/:id/ban",
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid seller id");
    const { banned } = banSchema.parse(req.body ?? {});
    const seller = await collections.users().findOne({ _id: id });
    if (!seller) throw new ApiError(404, "Seller not found");
    if (seller.role === "admin") throw new ApiError(400, "Admin accounts cannot be banned");
    await collections.users().updateOne(
      { _id: id },
      { $set: { isBanned: banned, updatedAt: new Date() } },
    );
    res.json({
      success: true,
      message: banned ? "Seller banned" : "Seller unbanned",
    });
  }),
);
