import { Router } from "express";
import { ObjectId, type Filter, type Sort } from "mongodb";
import { z } from "zod";
import {
  collections,
  maybeObjectId,
  type ListingDoc,
} from "../../db/mongo.js";
import {
  optionalAuth,
  requireApprovedSeller,
  requireAuth,
  requireRole,
} from "../../middleware/auth.js";
import { enrichListings } from "../../services/enrich.js";
import {
  ApiError,
  asyncHandler,
  escapeRegex,
  parseNumber,
  parsePagination,
  serialize,
} from "../../utils/http.js";
import { notify } from "../../utils/notify.js";

export const listingsRouter = Router();
export const sellerListingsRouter = Router();
export const adminListingsRouter = Router();

const conditionEnum = z.enum(["new", "like-new", "used", "refurbished"]);

const imageSchema = z
  .string()
  .trim()
  .min(1, "Image is required")
  .max(3_000_000)
  .refine(
    (value) => /^https?:\/\//i.test(value) || value.startsWith("data:image/"),
    "Image must be a valid URL or uploaded image",
  );

const listingSchema = z.object({
  title: z.string().trim().min(3, "Title must be at least 3 characters").max(120),
  description: z
    .string()
    .trim()
    .min(20, "Description must be at least 20 characters")
    .max(5000),
  images: z.array(imageSchema).min(1, "At least one image is required").max(5),
  price: z.coerce
    .number()
    .positive("Price must be greater than 0")
    .max(10_000_000, "Price is too large"),
  categoryId: z.string().min(1, "Category is required"),
  condition: conditionEnum,
  location: z.string().trim().min(2, "Location is required").max(100),
});

const listingUpdateSchema = listingSchema.partial();

function buildListingFilter(query: Record<string, unknown>) {
  const filter: Filter<ListingDoc> = {
    status: "approved",
    isDeleted: { $ne: true },
  };
  const and: Filter<ListingDoc>[] = [];

  if (typeof query.q === "string" && query.q.trim()) {
    const regex = new RegExp(escapeRegex(query.q.trim()), "i");
    and.push({ $or: [{ title: regex }, { description: regex }] } as Filter<ListingDoc>);
  }

  const minPrice = parseNumber(query.minPrice ?? query.min);
  const maxPrice = parseNumber(query.maxPrice ?? query.max);
  if (minPrice !== undefined || maxPrice !== undefined) {
    const price: Record<string, number> = {};
    if (minPrice !== undefined) price.$gte = minPrice;
    if (maxPrice !== undefined) price.$lte = maxPrice;
    and.push({ price } as Filter<ListingDoc>);
  }

  if (
    typeof query.condition === "string" &&
    conditionEnum.safeParse(query.condition).success
  ) {
    and.push({ condition: query.condition as ListingDoc["condition"] });
  }

  if (typeof query.location === "string" && query.location.trim()) {
    and.push({
      location: new RegExp(escapeRegex(query.location.trim()), "i"),
    } as Filter<ListingDoc>);
  }

  if (typeof query.sellerId === "string" && maybeObjectId(query.sellerId)) {
    and.push({ sellerId: maybeObjectId(query.sellerId)! });
  }

  if (query.featured === "true") {
    and.push({ isFeatured: true });
  }

  if (and.length > 0) {
    filter.$and = and;
  }
  return filter;
}

function resolveSort(sort: unknown): Sort {
  switch (sort) {
    case "price_asc":
      return { price: 1, _id: 1 };
    case "price_desc":
      return { price: -1, _id: 1 };
    case "popular":
      return { views: -1, createdAt: -1, _id: 1 };
    case "oldest":
      return { createdAt: 1, _id: 1 };
    case "newest":
    default:
      return { createdAt: -1, _id: 1 };
  }
}

listingsRouter.get(
  "/",
  optionalAuth,
  asyncHandler(async (req, res) => {
    const query = req.query as Record<string, unknown>;
    const filter = buildListingFilter(query);

    if (typeof query.category === "string" && query.category.trim()) {
      let categoryId = maybeObjectId(query.category);
      if (!categoryId) {
        const category = await collections
          .categories()
          .findOne({ name: new RegExp(`^${escapeRegex(query.category.trim())}$`, "i") });
        categoryId = category?._id ?? null;
      }
      if (!categoryId) {
        res.json({
          success: true,
          data: {
            items: [],
            pagination: { page: 1, limit: 9, total: 0, totalPages: 0, hasNextPage: false, hasPrevPage: false },
          },
        });
        return;
      }
      filter.categoryId = categoryId;
    }

    const { page, limit, skip } = parsePagination(query, 9);
    const [items, total] = await Promise.all([
      collections
        .listings()
        .find(filter)
        .sort(resolveSort(query.sort))
        .skip(skip)
        .limit(limit)
        .toArray(),
      collections.listings().countDocuments(filter),
    ]);
    const totalPages = Math.ceil(total / limit);
    res.json({
      success: true,
      data: {
        items: await enrichListings(items),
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

listingsRouter.get(
  "/:id",
  optionalAuth,
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid listing id");
    const listing = await collections.listings().findOne({ _id: id });
    if (!listing || listing.isDeleted) throw new ApiError(404, "Listing not found");
    const isOwner = req.user && String(listing.sellerId) === req.user.id;
    const isAdmin = req.user?.role === "admin";
    if (listing.status !== "approved" && !isOwner && !isAdmin) {
      throw new ApiError(404, "Listing not found");
    }
    if (listing.status === "approved") {
      await collections.listings().updateOne({ _id: id }, { $inc: { views: 1 } });
      listing.views = (listing.views ?? 0) + 1;
    }
    const [enriched] = await enrichListings([listing]);

    const reviews = await collections
      .reviews()
      .aggregate([
        { $match: { sellerId: listing.sellerId } },
        { $sort: { createdAt: -1 } },
        { $limit: 4 },
        {
          $lookup: {
            from: "users",
            localField: "reviewerId",
            foreignField: "_id",
            as: "reviewer",
          },
        },
        { $unwind: { path: "$reviewer", preserveNullAndEmptyArrays: true } },
        {
          $project: {
            rating: 1,
            comment: 1,
            createdAt: 1,
            reviewer: { name: "$reviewer.name", profileImage: "$reviewer.profileImage" },
          },
        },
      ])
      .toArray();

    res.json({
      success: true,
      data: {
        ...enriched,
        reviews: reviews.map((r) => serialize(r)),
      },
    });
  }),
);

// ---------------- Seller listing management ----------------
sellerListingsRouter.use(requireAuth, requireApprovedSeller);

sellerListingsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const sellerId = maybeObjectId(req.user!.id)!;
    const filter: Filter<ListingDoc> = { sellerId, isDeleted: { $ne: true } };
    if (typeof req.query.status === "string" && req.query.status) {
      filter.status = req.query.status as ListingDoc["status"];
    }
    if (typeof req.query.q === "string" && req.query.q.trim()) {
      filter.title = new RegExp(escapeRegex(req.query.q.trim()), "i");
    }
    const listings = await collections
      .listings()
      .find(filter)
      .sort({ createdAt: -1 })
      .toArray();
    const orderCounts = await collections
      .orders()
      .aggregate([
        { $match: { sellerId } },
        { $group: { _id: "$listingId", count: { $sum: 1 } } },
      ])
      .toArray();
    const countMap = new Map(orderCounts.map((c) => [String(c._id), c.count as number]));
    const enriched = await enrichListings(listings);
    res.json({
      success: true,
      data: enriched.map((item: any) => ({
        ...item,
        orderCount: countMap.get(item.id) ?? 0,
      })),
    });
  }),
);

sellerListingsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid listing id");
    const listing = await collections.listings().findOne({
      _id: id,
      sellerId: maybeObjectId(req.user!.id)!,
    });
    if (!listing) throw new ApiError(404, "Listing not found");
    const [enriched] = await enrichListings([listing]);
    res.json({ success: true, data: enriched });
  }),
);

sellerListingsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const body = listingSchema.parse(req.body ?? {});
    const categoryId = maybeObjectId(body.categoryId);
    if (!categoryId) throw new ApiError(400, "Invalid category");
    const category = await collections.categories().findOne({ _id: categoryId });
    if (!category) throw new ApiError(400, "Selected category does not exist");

    const now = new Date();
    const doc: ListingDoc = {
      _id: new ObjectId(),
      title: body.title,
      description: body.description,
      images: body.images,
      price: body.price,
      categoryId,
      condition: body.condition,
      location: body.location,
      sellerId: maybeObjectId(req.user!.id)!,
      status: "pending",
      isFeatured: false,
      views: 0,
      createdAt: now,
      updatedAt: now,
    };
    await collections.listings().insertOne(doc);
    res.status(201).json({
      success: true,
      message: "Listing created and submitted for admin approval",
      data: serialize(doc as unknown as Record<string, unknown>),
    });
  }),
);

sellerListingsRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid listing id");
    const sellerId = maybeObjectId(req.user!.id)!;
    const listing = await collections.listings().findOne({ _id: id, sellerId });
    if (!listing || listing.isDeleted) throw new ApiError(404, "Listing not found");
    if (listing.status === "sold") {
      throw new ApiError(400, "Sold listings cannot be edited");
    }
    const activeOrders = await collections.orders().countDocuments({
      listingId: id,
      status: { $in: ["confirmed", "shipped", "delivered"] },
      paymentStatus: "paid",
    });
    if (activeOrders > 0) {
      throw new ApiError(400, "Listings with active confirmed orders cannot be edited");
    }

    const body = listingUpdateSchema.parse(req.body ?? {});
    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (body.title !== undefined) updates.title = body.title;
    if (body.description !== undefined) updates.description = body.description;
    if (body.images !== undefined) updates.images = body.images;
    if (body.price !== undefined) updates.price = body.price;
    if (body.condition !== undefined) updates.condition = body.condition;
    if (body.location !== undefined) updates.location = body.location;
    if (body.categoryId !== undefined) {
      const categoryId = maybeObjectId(body.categoryId);
      if (!categoryId) throw new ApiError(400, "Invalid category");
      const category = await collections.categories().findOne({ _id: categoryId });
      if (!category) throw new ApiError(400, "Selected category does not exist");
      updates.categoryId = categoryId;
    }
    // Any edit requires a fresh admin approval.
    updates.status = "pending";
    await collections.listings().updateOne({ _id: id }, { $set: updates });
    const updated = await collections.listings().findOne({ _id: id });
    res.json({
      success: true,
      message: "Listing updated and sent for admin approval",
      data: serialize(updated as unknown as Record<string, unknown>),
    });
  }),
);

sellerListingsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid listing id");
    const sellerId = maybeObjectId(req.user!.id)!;
    const listing = await collections.listings().findOne({ _id: id, sellerId });
    if (!listing) throw new ApiError(404, "Listing not found");
    const orderCount = await collections.orders().countDocuments({ listingId: id });
    if (orderCount > 0) {
      await collections.listings().updateOne(
        { _id: id },
        { $set: { isDeleted: true, updatedAt: new Date() } },
      );
      res.json({
        success: true,
        message: "Listing removed. Existing order history has been preserved.",
      });
      return;
    }
    await collections.listings().deleteOne({ _id: id });
    res.json({ success: true, message: "Listing deleted successfully" });
  }),
);

// ---------------- Admin listing moderation ----------------
adminListingsRouter.use(requireAuth, requireRole("admin"));

adminListingsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const query = req.query as Record<string, unknown>;
    const filter: Filter<ListingDoc> = {};
    if (query.includeDeleted !== "true") filter.isDeleted = { $ne: true };
    const and: Filter<ListingDoc>[] = [];
    if (typeof query.search === "string" && query.search.trim()) {
      const regex = new RegExp(escapeRegex(query.search.trim()), "i");
      and.push({ $or: [{ title: regex }, { description: regex }] } as Filter<ListingDoc>);
    }
    if (typeof query.status === "string" && query.status) {
      and.push({ status: query.status as ListingDoc["status"] });
    }
    if (typeof query.condition === "string" && conditionEnum.safeParse(query.condition).success) {
      and.push({ condition: query.condition as ListingDoc["condition"] });
    }
    if (typeof query.categoryId === "string" && maybeObjectId(query.categoryId)) {
      and.push({ categoryId: maybeObjectId(query.categoryId)! });
    }
    if (and.length) filter.$and = and;

    const { page, limit, skip } = parsePagination(query, 12);
    const sort: Sort =
      query.sort === "price_asc"
        ? { price: 1, _id: 1 }
        : query.sort === "price_desc"
          ? { price: -1, _id: 1 }
          : query.sort === "oldest"
            ? { createdAt: 1, _id: 1 }
            : { createdAt: -1, _id: 1 };

    const [items, total] = await Promise.all([
      collections.listings().find(filter).sort(sort).skip(skip).limit(limit).toArray(),
      collections.listings().countDocuments(filter),
    ]);
    const totalPages = Math.ceil(total / limit);
    res.json({
      success: true,
      data: {
        items: await enrichListings(items),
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

adminListingsRouter.patch(
  "/:id/approve",
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid listing id");
    const listing = await collections
      .listings()
      .findOneAndUpdate(
        { _id: id, isDeleted: { $ne: true } },
        { $set: { status: "approved", updatedAt: new Date() } },
        { returnDocument: "after" },
      );
    if (!listing) throw new ApiError(404, "Listing not found");
    await notify(
      listing.sellerId,
      "Listing approved",
      `Your listing "${listing.title}" is now live on Bechedaw.`,
      "listing-approved",
      `/listings/${id}`,
    );
    res.json({ success: true, message: "Listing approved and published" });
  }),
);

adminListingsRouter.patch(
  "/:id/reject",
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid listing id");
    const listing = await collections
      .listings()
      .findOneAndUpdate(
        { _id: id, isDeleted: { $ne: true } },
        { $set: { status: "rejected", updatedAt: new Date() } },
        { returnDocument: "after" },
      );
    if (!listing) throw new ApiError(404, "Listing not found");
    await notify(
      listing.sellerId,
      "Listing rejected",
      `Your listing "${listing.title}" was not approved. Please review our guidelines and edit it.`,
      "listing-rejected",
      "/dashboard/seller/listings",
    );
    res.json({ success: true, message: "Listing rejected" });
  }),
);

adminListingsRouter.patch(
  "/:id/feature",
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid listing id");
    const featured = Boolean(req.body?.featured);
    const listing = await collections.listings().findOneAndUpdate(
      { _id: id, isDeleted: { $ne: true } },
      { $set: { isFeatured: featured, updatedAt: new Date() } },
      { returnDocument: "after" },
    );
    if (!listing) throw new ApiError(404, "Listing not found");
    res.json({
      success: true,
      message: featured ? "Listing featured" : "Listing removed from featured",
    });
  }),
);

adminListingsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid listing id");
    const listing = await collections.listings().findOne({ _id: id });
    if (!listing) throw new ApiError(404, "Listing not found");
    const orderCount = await collections.orders().countDocuments({ listingId: id });
    if (orderCount > 0) {
      await collections.listings().updateOne(
        { _id: id },
        { $set: { isDeleted: true, updatedAt: new Date() } },
      );
    } else {
      await collections.listings().deleteOne({ _id: id });
    }
    await notify(
      listing.sellerId,
      "Listing removed by admin",
      `Your listing "${listing.title}" was removed by a moderator.`,
      "listing-removed",
      "/dashboard/seller/listings",
    );
    res.json({ success: true, message: "Listing removed" });
  }),
);
