import { Router } from "express";
import { z } from "zod";
import { collections, maybeObjectId } from "../../db/mongo.js";
import { getFreshUser, requireAuth } from "../../middleware/auth.js";
import { enrichListings } from "../../services/enrich.js";
import { ApiError, asyncHandler, publicUser } from "../../utils/http.js";

export const usersRouter = Router();

const updateProfileSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(80).optional(),
  profileImage: z.string().trim().max(3_000_000).optional(),
  phone: z.string().trim().max(30).optional(),
  address: z.string().trim().max(250).optional(),
  businessName: z.string().trim().max(120).optional(),
  businessDescription: z.string().trim().max(2000).optional(),
});

usersRouter.get(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await getFreshUser(req.user!.id);
    res.json({ success: true, data: publicUser(user) });
  }),
);

usersRouter.patch(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    const body = updateProfileSchema.parse(req.body ?? {});
    const updates: Record<string, unknown> = { updatedAt: new Date() };
    for (const [key, value] of Object.entries(body)) {
      if (value !== undefined) updates[key] = value;
    }
    const user = await getFreshUser(req.user!.id);
    if (!user.role || user.role !== "seller") {
      delete updates.businessName;
      delete updates.businessDescription;
    }
    await collections.users().updateOne({ _id: user._id }, { $set: updates });
    const updated = await getFreshUser(req.user!.id);
    res.json({ success: true, message: "Profile updated successfully", data: publicUser(updated) });
  }),
);

usersRouter.get(
  "/me/wishlist",
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await getFreshUser(req.user!.id);
    const ids = (user.wishlist ?? []).map((id) => maybeObjectId(id)).filter(Boolean);
    if (ids.length === 0) {
      res.json({ success: true, data: [] });
      return;
    }
    const listings = await collections
      .listings()
      .find({ _id: { $in: ids as NonNullable<typeof ids[number]>[] }, status: "approved", isDeleted: { $ne: true } })
      .toArray();
    res.json({ success: true, data: await enrichListings(listings) });
  }),
);

usersRouter.post(
  "/me/wishlist/:listingId",
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await getFreshUser(req.user!.id);
    const listingId = maybeObjectId(req.params.listingId);
    if (!listingId) throw new ApiError(400, "Invalid listing id");
    const listing = await collections.listings().findOne({ _id: listingId });
    if (!listing || listing.isDeleted) throw new ApiError(404, "Listing not found");

    const wishlist = (user.wishlist ?? []).map((id) => String(id));
    const idStr = String(listingId);
    const exists = wishlist.includes(idStr);
    const next = exists ? wishlist.filter((id) => id !== idStr) : [...wishlist, idStr];

    await collections.users().updateOne(
      { _id: user._id },
      { $set: { wishlist: next.map((id) => maybeObjectId(id)!), updatedAt: new Date() } },
    );
    res.json({
      success: true,
      message: exists ? "Removed from wishlist" : "Added to wishlist",
      data: { saved: !exists },
    });
  }),
);

usersRouter.get(
  "/:id/public",
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid user id");
    const user = await collections.users().findOne({ _id: id });
    if (!user || user.isBanned) throw new ApiError(404, "User not found");
    const rating = await collections
      .reviews()
      .aggregate([
        { $match: { sellerId: user._id } },
        { $group: { _id: null, avg: { $avg: "$rating" }, count: { $sum: 1 } } },
      ])
      .toArray();
    res.json({
      success: true,
      data: {
        id: String(user._id),
        name: user.name,
        profileImage: user.profileImage ?? user.image ?? null,
        role: user.role,
        sellerStatus: user.sellerStatus ?? null,
        businessName: user.businessName ?? null,
        businessDescription: user.businessDescription ?? null,
        address: user.address ?? null,
        rating: Number((rating[0]?.avg ?? 0).toFixed(2)),
        reviewCount: rating[0]?.count ?? 0,
        memberSince: user.createdAt ?? null,
      },
    });
  }),
);
