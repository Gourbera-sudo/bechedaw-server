import { Router } from "express";
import { ObjectId } from "mongodb";
import { z } from "zod";
import { collections, maybeObjectId, type SellerApplicationDoc } from "../../db/mongo.js";
import { getFreshUser, requireAuth, requireRole } from "../../middleware/auth.js";
import { ApiError, asyncHandler, serialize } from "../../utils/http.js";
import { notify } from "../../utils/notify.js";

export const sellerApplicationsRouter = Router();
export const adminSellerApplicationsRouter = Router();

const applicationSchema = z.object({
  businessName: z.string().trim().min(2, "Business name is required").max(120),
  businessDescription: z
    .string()
    .trim()
    .min(10, "Tell us a bit more about what you sell")
    .max(2000),
  nidOrDocument: z.string().trim().min(3, "A document image or URL is required").max(3_000_000),
});

sellerApplicationsRouter.use(requireAuth);

sellerApplicationsRouter.get(
  "/me",
  asyncHandler(async (req, res) => {
    const userId = maybeObjectId(req.user!.id)!;
    const application = await collections
      .sellerApplications()
      .find({ userId })
      .sort({ createdAt: -1 })
      .limit(1)
      .next();
    res.json({
      success: true,
      data: application
        ? serialize(application as unknown as Record<string, unknown>)
        : null,
    });
  }),
);

sellerApplicationsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const body = applicationSchema.parse(req.body ?? {});
    const user = await getFreshUser(req.user!.id);

    if (user.role === "admin") {
      throw new ApiError(400, "Admins already have seller permissions");
    }
    if (user.role === "seller" && user.sellerStatus === "approved") {
      throw new ApiError(400, "You are already an approved seller");
    }
    if (user.role === "seller" && user.sellerStatus === "pending") {
      // Seller-registration accounts may submit their application once.
      const existingForSeller = await collections
        .sellerApplications()
        .findOne({ userId: user._id, status: "pending" });
      if (existingForSeller) {
        throw new ApiError(409, "Your seller application is already pending review");
      }
    }

    const existing = await collections
      .sellerApplications()
      .find({ userId: user._id })
      .sort({ createdAt: -1 })
      .limit(1)
      .next();
    if (existing?.status === "pending") {
      throw new ApiError(409, "You already have a pending seller application");
    }
    if (existing?.status === "approved") {
      throw new ApiError(400, "Your seller application was already approved");
    }

    let applicationId = new ObjectId();
    if (existing && existing.status === "rejected") {
      applicationId = existing._id;
      await collections.sellerApplications().updateOne(
        { _id: existing._id },
        {
          $set: {
            businessName: body.businessName,
            businessDescription: body.businessDescription,
            nidOrDocument: body.nidOrDocument,
            status: "pending",
            reviewedBy: null,
            reviewedAt: null,
            createdAt: new Date(),
          },
        },
      );
    } else {
      const doc: SellerApplicationDoc = {
        _id: applicationId,
        userId: user._id,
        businessName: body.businessName,
        businessDescription: body.businessDescription,
        nidOrDocument: body.nidOrDocument,
        status: "pending",
        reviewedBy: null,
        reviewedAt: null,
        createdAt: new Date(),
      };
      await collections.sellerApplications().insertOne(doc);
    }

    await collections.users().updateOne(
      { _id: user._id },
      {
        $set: {
          sellerStatus: "pending",
          businessName: body.businessName,
          businessDescription: body.businessDescription,
          updatedAt: new Date(),
        },
      },
    );

    res.status(201).json({
      success: true,
      message: "Seller application submitted. Our team will review it shortly.",
      data: { id: String(applicationId), status: "pending" },
    });
  }),
);

adminSellerApplicationsRouter.use(requireAuth, requireRole("admin"));

adminSellerApplicationsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    const match: Record<string, unknown> = {};
    if (status && ["pending", "approved", "rejected"].includes(status)) {
      match.status = status;
    }
    const applications = await collections
      .sellerApplications()
      .aggregate([
        { $match: match },
        { $sort: { createdAt: -1 } },
        {
          $lookup: {
            from: "users",
            localField: "userId",
            foreignField: "_id",
            as: "user",
          },
        },
        { $unwind: { path: "$user", preserveNullAndEmptyArrays: true } },
        {
          $project: {
            "user.password": 0,
            "user.emailVerified": 0,
          },
        },
      ])
      .toArray();
    res.json({ success: true, data: applications.map((a) => serialize(a)) });
  }),
);

adminSellerApplicationsRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid application id");
    const action = req.body?.action;
    if (action !== "approve" && action !== "reject") {
      throw new ApiError(400, "Action must be approve or reject");
    }
    const application = await collections.sellerApplications().findOne({ _id: id });
    if (!application) throw new ApiError(404, "Application not found");
    if (application.status !== "pending") {
      throw new ApiError(400, "This application has already been reviewed");
    }

    const adminId = maybeObjectId(req.user!.id)!;
    const now = new Date();
    const status = action === "approve" ? "approved" : "rejected";

    await collections.sellerApplications().updateOne(
      { _id: id },
      { $set: { status, reviewedBy: adminId, reviewedAt: now } },
    );

    if (action === "approve") {
      await collections.users().updateOne(
        { _id: application.userId },
        {
          $set: {
            role: "seller",
            sellerStatus: "approved",
            businessName: application.businessName,
            businessDescription: application.businessDescription,
            updatedAt: now,
          },
        },
      );
      await notify(
        application.userId,
        "Seller application approved",
        "Congratulations! Your seller account is approved. You can now create listings.",
        "seller-approved",
        "/dashboard/seller",
      );
    } else {
      await collections.users().updateOne(
        { _id: application.userId },
        {
          $set: { role: "user", sellerStatus: "rejected", updatedAt: now },
        },
      );
      await notify(
        application.userId,
        "Seller application rejected",
        "Your seller application was not approved. You can update and resubmit it anytime.",
        "seller-rejected",
        "/dashboard/user/become-seller",
      );
    }

    res.json({
      success: true,
      message: action === "approve" ? "Application approved" : "Application rejected",
    });
  }),
);
