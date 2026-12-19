import { Router } from "express";
import { ObjectId, type Filter } from "mongodb";
import { z } from "zod";
import {
  collections,
  maybeObjectId,
  type ReviewDoc,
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

export const reviewsRouter = Router();
export const adminReviewsRouter = Router();

const reviewSchema = z.object({
  orderId: z.string().min(1, "Order is required"),
  rating: z.coerce
    .number()
    .int("Rating must be a whole number")
    .min(1, "Rating must be between 1 and 5")
    .max(5, "Rating must be between 1 and 5"),
  comment: z
    .string()
    .trim()
    .min(3, "Comment must be at least 3 characters")
    .max(1000, "Comment is too long"),
});

async function enrichReviews(reviews: ReviewDoc[]) {
  if (reviews.length === 0) return [];
  const userIds = [
    ...new Set(reviews.flatMap((r) => [String(r.reviewerId), String(r.sellerId)])),
  ].map((id) => maybeObjectId(id)!);
  const listingIds = [
    ...new Set(reviews.map((r) => String(r.listingId))),
  ].map((id) => maybeObjectId(id)!);
  const orderIds = reviews.map((r) => r.orderId);
  const [users, listings, orders] = await Promise.all([
    collections.users().find({ _id: { $in: userIds } }).toArray(),
    collections.listings().find({ _id: { $in: listingIds } }).toArray(),
    collections.orders().find({ _id: { $in: orderIds } }).toArray(),
  ]);
  const userMap = new Map(users.map((u) => [String(u._id), u]));
  const listingMap = new Map(listings.map((l) => [String(l._id), l]));
  const orderMap = new Map(orders.map((o) => [String(o._id), o]));

  return reviews.map((review) => {
    const reviewer = userMap.get(String(review.reviewerId));
    const seller = userMap.get(String(review.sellerId));
    const listing = listingMap.get(String(review.listingId));
    const order = orderMap.get(String(review.orderId));
    return {
      ...(serialize(review as unknown as Record<string, unknown>) as Record<string, any>),
      orderId: String(review.orderId),
      reviewerId: String(review.reviewerId),
      sellerId: String(review.sellerId),
      listingId: String(review.listingId),
      reviewer: reviewer
        ? {
            id: String(reviewer._id),
            name: reviewer.name,
            profileImage: reviewer.profileImage ?? reviewer.image ?? null,
            email: reviewer.email,
          }
        : null,
      seller: seller
        ? {
            id: String(seller._id),
            name: seller.name,
            businessName: seller.businessName ?? null,
          }
        : null,
      listing: listing
        ? {
            id: String(listing._id),
            title: listing.title,
            image: listing.images?.[0] ?? null,
          }
        : {
            id: String(review.listingId),
            title: order?.listingTitle ?? "Listing unavailable",
            image: order?.listingImage ?? null,
          },
      order: order
        ? {
            id: String(order._id),
            status: order.status,
            amount: order.amount,
            createdAt: order.createdAt,
          }
        : null,
    };
  });
}

reviewsRouter.post(
  "/",
  requireAuth,
  asyncHandler(async (req, res) => {
    const body = reviewSchema.parse(req.body ?? {});
    const orderId = maybeObjectId(body.orderId);
    if (!orderId) throw new ApiError(400, "Invalid order id");
    const reviewerId = maybeObjectId(req.user!.id)!;

    const order = await collections.orders().findOne({ _id: orderId });
    if (!order) throw new ApiError(404, "Order not found");
    if (String(order.buyerId) !== String(reviewerId)) {
      throw new ApiError(403, "Only the buyer of this order can leave a review");
    }
    if (order.status !== "delivered") {
      throw new ApiError(400, "Reviews can only be submitted for delivered orders");
    }
    const existing = await collections.reviews().findOne({ orderId });
    if (existing) {
      throw new ApiError(409, "You have already reviewed this order");
    }

    const doc: ReviewDoc = {
      _id: new ObjectId(),
      orderId,
      reviewerId,
      sellerId: order.sellerId,
      listingId: order.listingId,
      rating: body.rating,
      comment: body.comment,
      createdAt: new Date(),
    };
    await collections.reviews().insertOne(doc);
    await notify(
      order.sellerId,
      "New review received",
      `You received a ${body.rating}-star review for "${order.listingTitle ?? "your listing"}".`,
      "new-review",
      "/dashboard/seller/sales",
    );
    res.status(201).json({
      success: true,
      message: "Thank you for your review",
      data: serialize(doc as unknown as Record<string, unknown>),
    });
  }),
);

reviewsRouter.get(
  "/mine",
  requireAuth,
  asyncHandler(async (req, res) => {
    const reviewerId = maybeObjectId(req.user!.id)!;
    const reviews = await collections
      .reviews()
      .find({ reviewerId })
      .sort({ createdAt: -1 })
      .toArray();
    res.json({ success: true, data: await enrichReviews(reviews) });
  }),
);

reviewsRouter.get(
  "/testimonials",
  asyncHandler(async (_req, res) => {
    const reviews = await collections
      .reviews()
      .find({ rating: { $gte: 4 } })
      .sort({ createdAt: -1 })
      .limit(6)
      .toArray();
    res.json({ success: true, data: await enrichReviews(reviews) });
  }),
);

reviewsRouter.get(
  "/seller/:sellerId",
  asyncHandler(async (req, res) => {
    const sellerId = maybeObjectId(req.params.sellerId);
    if (!sellerId) throw new ApiError(400, "Invalid seller id");
    const reviews = await collections
      .reviews()
      .find({ sellerId })
      .sort({ createdAt: -1 })
      .limit(30)
      .toArray();
    const agg = await collections
      .reviews()
      .aggregate([
        { $match: { sellerId } },
        {
          $group: {
            _id: "$sellerId",
            avgRating: { $avg: "$rating" },
            reviewCount: { $sum: 1 },
          },
        },
      ])
      .toArray();
    res.json({
      success: true,
      data: {
        items: await enrichReviews(reviews),
        rating: agg[0] ? Number(agg[0].avgRating.toFixed(2)) : 0,
        reviewCount: agg[0]?.reviewCount ?? 0,
      },
    });
  }),
);

// ---------------- Admin review moderation ----------------
adminReviewsRouter.use(requireAuth, requireRole("admin"));

adminReviewsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const query = req.query as Record<string, unknown>;
    const filter: Filter<ReviewDoc> = {};
    const and: Filter<ReviewDoc>[] = [];
    if (typeof query.search === "string" && query.search.trim()) {
      const raw = query.search.trim();
      const regex = new RegExp(escapeRegex(raw), "i");
      const users = await collections
        .users()
        .find({ $or: [{ name: regex }, { email: regex }] })
        .project<{ _id: ObjectId }>({ _id: 1 })
        .toArray();
      const userIds = users.map((u) => u._id);
      and.push({
        $or: [
          { comment: regex },
          { reviewerId: { $in: userIds } },
          { sellerId: { $in: userIds } },
        ],
      } as Filter<ReviewDoc>);
    }
    if (typeof query.rating === "string" && query.rating) {
      const rating = Number(query.rating);
      if (Number.isInteger(rating) && rating >= 1 && rating <= 5) {
        and.push({ rating });
      }
    }
    if (and.length) filter.$and = and;

    const { page, limit, skip } = parsePagination(query, 12);
    const [reviews, total] = await Promise.all([
      collections
        .reviews()
        .find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .toArray(),
      collections.reviews().countDocuments(filter),
    ]);
    const totalPages = Math.ceil(total / limit);
    res.json({
      success: true,
      data: {
        items: await enrichReviews(reviews),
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

adminReviewsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid review id");
    const review = await collections.reviews().findOne({ _id: id });
    if (!review) throw new ApiError(404, "Review not found");
    await collections.reviews().deleteOne({ _id: id });
    await notify(
      review.reviewerId,
      "Review removed",
      "A review you submitted was removed by a moderator for violating our guidelines.",
      "review-removed",
      "/dashboard/user/reviews",
    );
    res.json({ success: true, message: "Review removed" });
  }),
);
