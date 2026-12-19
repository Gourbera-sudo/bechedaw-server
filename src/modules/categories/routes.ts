import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { collections, maybeObjectId, type CategoryDoc } from "../../db/mongo.js";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { ApiError, asyncHandler, serialize } from "../../utils/http.js";

export const categoriesRouter = Router();
export const adminCategoriesRouter = Router();

const categorySchema = z.object({
  name: z.string().trim().min(2, "Category name is required").max(60),
  description: z.string().trim().min(5, "Description must be at least 5 characters").max(500),
  image: z.string().trim().min(1, "Image is required").max(3_000_000),
  isActive: z.boolean().optional().default(true),
});

const categoryUpdateSchema = categorySchema.partial();

function categoryWithCountsPipeline(match: Record<string, unknown>) {
  return [
    { $match: match },
    {
      $lookup: {
        from: "listings",
        let: { categoryId: "$_id" },
        pipeline: [
          {
            $match: {
              $expr: { $eq: ["$categoryId", "$$categoryId"] },
              isDeleted: { $ne: true },
            },
          },
          { $count: "count" },
        ],
        as: "listingStats",
      },
    },
    {
      $addFields: {
        listingCount: { $ifNull: [{ $arrayElemAt: ["$listingStats.count", 0] }, 0] },
      },
    },
    { $project: { listingStats: 0 } },
    { $sort: { name: 1 } },
  ];
}

categoriesRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const categories = await collections
      .categories()
      .aggregate<Record<string, any>>(categoryWithCountsPipeline({ isActive: true }))
      .toArray();
    res.json({
      success: true,
      data: categories.map((c) => serialize(c)),
    });
  }),
);

categoriesRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid category id");
    const categories = await collections
      .categories()
      .aggregate<Record<string, any>>(
        categoryWithCountsPipeline({ _id: id, isActive: true }),
      )
      .toArray();
    if (categories.length === 0) throw new ApiError(404, "Category not found");
    res.json({ success: true, data: serialize(categories[0]) });
  }),
);

adminCategoriesRouter.use(requireAuth, requireRole("admin"));

adminCategoriesRouter.get(
  "/",
  asyncHandler(async (_req, res) => {
    const categories = await collections
      .categories()
      .aggregate<Record<string, any>>(categoryWithCountsPipeline({}))
      .toArray();
    res.json({ success: true, data: categories.map((c) => serialize(c)) });
  }),
);

adminCategoriesRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const body = categorySchema.parse(req.body ?? {});
    const doc: CategoryDoc = {
      _id: new ObjectId(),
      name: body.name,
      description: body.description,
      image: body.image,
      isActive: body.isActive,
      createdAt: new Date(),
    };
    await collections.categories().insertOne(doc);
    res.status(201).json({
      success: true,
      message: "Category created successfully",
      data: serialize(doc as unknown as Record<string, unknown>),
    });
  }),
);

adminCategoriesRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid category id");
    const body = categoryUpdateSchema.parse(req.body ?? {});
    const result = await collections.categories().findOneAndUpdate(
      { _id: id },
      { $set: body },
      { returnDocument: "after" },
    );
    if (!result) throw new ApiError(404, "Category not found");
    res.json({
      success: true,
      message: "Category updated successfully",
      data: serialize(result as unknown as Record<string, unknown>),
    });
  }),
);

adminCategoriesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid category id");
    const existing = await collections.categories().findOne({ _id: id });
    if (!existing) throw new ApiError(404, "Category not found");
    const listingCount = await collections.listings().countDocuments({ categoryId: id });
    if (listingCount > 0) {
      throw new ApiError(
        400,
        "Cannot delete a category that has listings attached to it",
      );
    }
    await collections.categories().deleteOne({ _id: id });
    res.json({ success: true, message: "Category deleted successfully" });
  }),
);
