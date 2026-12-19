import { Router } from "express";
import { collections, maybeObjectId } from "../../db/mongo.js";
import {
  getFreshUser,
  requireApprovedSeller,
  requireAuth,
  requireRole,
} from "../../middleware/auth.js";
import { enrichOrders } from "../../services/enrich.js";
import { asyncHandler, serialize } from "../../utils/http.js";

export const statsRouter = Router();

function recentMonthSeries(count = 6) {
  const now = new Date();
  const series: { key: string; label: string }[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    series.push({
      key: `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`,
      label: date.toLocaleString("en-US", { month: "short", timeZone: "UTC" }),
    });
  }
  return series;
}

function monthsAgo(count = 6) {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (count - 1), 1));
}

statsRouter.get(
  "/admin",
  requireAuth,
  requireRole("admin"),
  asyncHandler(async (_req, res) => {
    const sixMonthsAgo = monthsAgo(6);

    const [
      userCounts,
      listingStatusAgg,
      orderAgg,
      monthlyListingAgg,
      monthlyOrderAgg,
      categoryAgg,
      applicationStatusAgg,
      monthlyApplicationAgg,
      recentOrdersRaw,
    ] = await Promise.all([
      collections
        .users()
        .aggregate([
          {
            $group: {
              _id: null,
              users: { $sum: { $cond: [{ $eq: ["$role", "user"] }, 1, 0] } },
              sellers: {
                $sum: {
                  $cond: [
                    {
                      $or: [
                        { $eq: ["$role", "seller"] },
                        { $in: ["$sellerStatus", ["pending", "approved"]] },
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
              pendingSellers: { $sum: { $cond: [{ $eq: ["$sellerStatus", "pending"] }, 1, 0] } },
              approvedSellers: { $sum: { $cond: [{ $eq: ["$sellerStatus", "approved"] }, 1, 0] } },
              rejectedSellers: { $sum: { $cond: [{ $eq: ["$sellerStatus", "rejected"] }, 1, 0] } },
              totalAccounts: { $sum: 1 },
            },
          },
          {
            $project: {
              _id: 0,
              users: 1,
              sellers: 1,
              pendingSellers: 1,
              approvedSellers: 1,
              rejectedSellers: 1,
              totalAccounts: 1,
            },
          },
        ])
        .toArray(),
      collections
        .listings()
        .aggregate([
          { $match: { isDeleted: { $ne: true } } },
          { $group: { _id: "$status", count: { $sum: 1 }, views: { $sum: "$views" } } },
          { $project: { _id: 0, status: "$_id", count: 1, views: 1 } },
          { $sort: { count: -1 } },
        ])
        .toArray(),
      collections
        .orders()
        .aggregate([
          {
            $group: {
              _id: null,
              totalOrders: { $sum: 1 },
              revenue: {
                $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0] },
              },
              paidOrders: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0] } },
            },
          },
          { $project: { _id: 0, totalOrders: 1, revenue: 1, paidOrders: 1 } },
        ])
        .toArray(),
      collections
        .listings()
        .aggregate([
          { $match: { createdAt: { $gte: sixMonthsAgo }, isDeleted: { $ne: true } } },
          {
            $group: {
              _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
              count: { $sum: 1 },
            },
          },
        ])
        .toArray(),
      collections
        .orders()
        .aggregate([
          { $match: { createdAt: { $gte: sixMonthsAgo } } },
          {
            $group: {
              _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
              orders: { $sum: 1 },
              revenue: {
                $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0] },
              },
            },
          },
        ])
        .toArray(),
      collections
        .listings()
        .aggregate([
          { $match: { isDeleted: { $ne: true } } },
          { $group: { _id: "$categoryId", count: { $sum: 1 } } },
          {
            $lookup: {
              from: "categories",
              localField: "_id",
              foreignField: "_id",
              as: "category",
            },
          },
          { $unwind: { path: "$category", preserveNullAndEmptyArrays: true } },
          {
            $project: {
              _id: 0,
              id: { $toString: "$_id" },
              name: { $ifNull: ["$category.name", "Uncategorized"] },
              count: 1,
            },
          },
          { $sort: { count: -1 } },
          { $limit: 8 },
        ])
        .toArray(),
      collections
        .sellerApplications()
        .aggregate([
          { $group: { _id: "$status", count: { $sum: 1 } } },
          { $project: { _id: 0, status: "$_id", count: 1 } },
        ])
        .toArray(),
      collections
        .sellerApplications()
        .aggregate([
          { $match: { createdAt: { $gte: sixMonthsAgo } } },
          {
            $group: {
              _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
              count: { $sum: 1 },
            },
          },
        ])
        .toArray(),
      collections.orders().find({}).sort({ createdAt: -1 }).limit(5).toArray(),
    ]);

    const series = recentMonthSeries(6);
    const listingMonthMap = new Map(monthlyListingAgg.map((m) => [String(m._id), m.count as number]));
    const orderMonthMap = new Map(monthlyOrderAgg.map((m) => [String(m._id), m]));
    const appMonthMap = new Map(monthlyApplicationAgg.map((m) => [String(m._id), m.count as number]));

    const monthlyTrends = series.map(({ key, label }) => ({
      month: key,
      label,
      listings: listingMonthMap.get(key) ?? 0,
      orders: (orderMonthMap.get(key)?.orders as number) ?? 0,
      revenue: (orderMonthMap.get(key)?.revenue as number) ?? 0,
    }));
    const applicationTrends = series.map(({ key, label }) => ({
      month: key,
      label,
      count: appMonthMap.get(key) ?? 0,
    }));

    const listingStatusMap = new Map(
      listingStatusAgg.map((s) => [String(s.status), s.count as number]),
    );
    const userCountsDoc = userCounts[0] ?? {
      users: 0,
      sellers: 0,
      pendingSellers: 0,
      approvedSellers: 0,
      rejectedSellers: 0,
      totalAccounts: 0,
    };
    const orderTotals = orderAgg[0] ?? { totalOrders: 0, revenue: 0, paidOrders: 0 };
    const applicationStatusMap = new Map(
      applicationStatusAgg.map((s) => [String(s.status), s.count as number]),
    );

    res.json({
      success: true,
      data: {
        totals: {
          users: userCountsDoc.users,
          sellers: userCountsDoc.sellers,
          pendingSellers: userCountsDoc.pendingSellers,
          approvedSellers: userCountsDoc.approvedSellers,
          rejectedSellers: userCountsDoc.rejectedSellers,
          totalAccounts: userCountsDoc.totalAccounts,
          listings: listingStatusAgg.reduce((sum, s) => sum + (s.count as number), 0),
          activeListings: listingStatusMap.get("approved") ?? 0,
          pendingListings: listingStatusMap.get("pending") ?? 0,
          soldListings: listingStatusMap.get("sold") ?? 0,
          rejectedListings: listingStatusMap.get("rejected") ?? 0,
          orders: orderTotals.totalOrders,
          paidOrders: orderTotals.paidOrders,
          revenue: orderTotals.revenue,
          pendingApplications: applicationStatusMap.get("pending") ?? 0,
          approvedApplications: applicationStatusMap.get("approved") ?? 0,
          rejectedApplications: applicationStatusMap.get("rejected") ?? 0,
        },
        listingStatusDistribution: listingStatusAgg.map((s) => ({
          status: String(s.status),
          count: s.count as number,
        })),
        monthlyTrends,
        categoryDistribution: categoryAgg.map((c) => serialize(c)),
        applicationTrends,
        applicationStatusDistribution: applicationStatusAgg.map((s) => ({
          status: String(s.status),
          count: s.count as number,
        })),
        recentOrders: await enrichOrders(recentOrdersRaw),
      },
    });
  }),
);

statsRouter.get(
  "/seller",
  requireAuth,
  requireApprovedSeller,
  asyncHandler(async (req, res) => {
    const sellerId = maybeObjectId(req.user!.id)!;
    const sixMonthsAgo = monthsAgo(6);

    const [listingAgg, orderAgg, monthlyAgg, recentOrdersRaw] = await Promise.all([
      collections
        .listings()
        .aggregate()
        .match({ sellerId, isDeleted: { $ne: true } })
        .group({
          _id: "$status",
          count: { $sum: 1 },
          views: { $sum: "$views" },
        })
        .project({ _id: 0, status: "$_id", count: 1, views: 1 })
        .sort({ count: -1 })
        .toArray(),
      collections
        .orders()
        .aggregate()
        .match({ sellerId })
        .group({
          _id: null,
          ordersReceived: { $sum: 1 },
          revenue: {
            $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0] },
          },
          pendingShipments: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $eq: ["$status", "confirmed"] },
                    { $eq: ["$paymentStatus", "paid"] },
                  ],
                },
                1,
                0,
              ],
            },
          },
          deliveredOrders: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } },
          paidOrders: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0] } },
        })
        .project({
          _id: 0,
          ordersReceived: 1,
          revenue: 1,
          pendingShipments: 1,
          deliveredOrders: 1,
          paidOrders: 1,
        })
        .toArray(),
      collections
        .orders()
        .aggregate()
        .match({ sellerId, createdAt: { $gte: sixMonthsAgo } })
        .group({
          _id: { $dateToString: { format: "%Y-%m", date: "$createdAt" } },
          orders: { $sum: 1 },
          revenue: {
            $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0] },
          },
        })
        .project({ _id: 0, month: "$_id", orders: 1, revenue: 1 })
        .sort({ month: 1 })
        .toArray(),
      collections.orders().find({ sellerId }).sort({ createdAt: -1 }).limit(5).toArray(),
    ]);

    const statusMap = new Map(listingAgg.map((s) => [String(s.status), s.count as number]));
    const viewsMap = new Map(listingAgg.map((s) => [String(s.status), s.views as number]));
    const totals = {
      totalListings: listingAgg.reduce((sum, s) => sum + (s.count as number), 0),
      activeListings: statusMap.get("approved") ?? 0,
      pendingListings: statusMap.get("pending") ?? 0,
      soldListings: statusMap.get("sold") ?? 0,
      rejectedListings: statusMap.get("rejected") ?? 0,
      totalViews: [...viewsMap.values()].reduce((sum, v) => sum + (v ?? 0), 0),
      ordersReceived: 0,
      revenue: 0,
      pendingShipments: 0,
      deliveredOrders: 0,
      paidOrders: 0,
      ...(orderAgg[0] ?? {}),
    };
    const monthMap = new Map(monthlyAgg.map((m) => [String(m.month), m]));
    const monthlyRevenue = recentMonthSeries(6).map(({ key, label }) => ({
      month: key,
      label,
      orders: (monthMap.get(key)?.orders as number) ?? 0,
      revenue: (monthMap.get(key)?.revenue as number) ?? 0,
    }));

    res.json({
      success: true,
      data: {
        totals,
        listingStatusDistribution: listingAgg.map((s) => ({
          status: String(s.status),
          count: s.count as number,
        })),
        monthlyRevenue,
        recentOrders: await enrichOrders(recentOrdersRaw),
      },
    });
  }),
);

statsRouter.get(
  "/user",
  requireAuth,
  asyncHandler(async (req, res) => {
    const buyerId = maybeObjectId(req.user!.id)!;
    const user = await getFreshUser(req.user!.id);

    const [orderAgg, statusAgg, recentOrdersRaw, recentReviewsRaw] = await Promise.all([
      collections
        .orders()
        .aggregate()
        .match({ buyerId })
        .group({
          _id: null,
          totalOrders: { $sum: 1 },
          totalSpent: {
            $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0] },
          },
          deliveredOrders: { $sum: { $cond: [{ $eq: ["$status", "delivered"] }, 1, 0] } },
        })
        .project({ _id: 0, totalOrders: 1, totalSpent: 1, deliveredOrders: 1 })
        .toArray(),
      collections
        .orders()
        .aggregate()
        .match({ buyerId })
        .group({ _id: "$status", count: { $sum: 1 } })
        .project({ _id: 0, status: "$_id", count: 1 })
        .sort({ count: -1 })
        .toArray(),
      collections.orders().find({ buyerId }).sort({ createdAt: -1 }).limit(5).toArray(),
      collections
        .reviews()
        .aggregate([
          { $match: { reviewerId: buyerId } },
          { $sort: { createdAt: -1 } },
          { $limit: 4 },
          {
            $lookup: {
              from: "listings",
              localField: "listingId",
              foreignField: "_id",
              as: "listing",
            },
          },
          { $unwind: { path: "$listing", preserveNullAndEmptyArrays: true } },
          {
            $lookup: {
              from: "users",
              localField: "sellerId",
              foreignField: "_id",
              as: "seller",
            },
          },
          { $unwind: { path: "$seller", preserveNullAndEmptyArrays: true } },
          {
            $project: {
              _id: 0,
              id: { $toString: "$_id" },
              rating: 1,
              comment: 1,
              createdAt: 1,
              listingId: { $toString: "$listingId" },
              listingTitle: { $ifNull: ["$listing.title", "Listing unavailable"] },
              listingImage: { $ifNull: [{ $arrayElemAt: ["$listing.images", 0] }, null] },
              sellerName: { $ifNull: ["$seller.businessName", "$seller.name"] },
            },
          },
        ])
        .toArray(),
    ]);

    const totals = {
      totalOrders: 0,
      totalSpent: 0,
      deliveredOrders: 0,
      wishlistCount: (user.wishlist ?? []).length,
      ...(orderAgg[0] ?? {}),
    };

    res.json({
      success: true,
      data: {
        totals,
        orderStatusDistribution: statusAgg.map((s) => ({
          status: String(s.status),
          count: s.count as number,
        })),
        recentOrders: await enrichOrders(recentOrdersRaw),
        recentReviews: recentReviewsRaw.map((r) => serialize(r)),
      },
    });
  }),
);
