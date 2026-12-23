import { Router } from "express";
import { collections, maybeObjectId } from "../../db/mongo.js";
import { requireAuth } from "../../middleware/auth.js";
import { ApiError, asyncHandler, serialize } from "../../utils/http.js";

export const notificationsRouter = Router();

notificationsRouter.get(
  "/",
  requireAuth,
  asyncHandler(async (req, res) => {
    const userId = maybeObjectId(req.user!.id)!;
    const [notifications, unreadCount] = await Promise.all([
      collections
        .notifications()
        .find({ userId })
        .sort({ createdAt: -1 })
        .limit(40)
        .toArray(),
      collections.notifications().countDocuments({ userId, read: false }),
    ]);
    res.json({
      success: true,
      data: {
        notifications: notifications.map((n) =>
          serialize(n as unknown as Record<string, unknown>),
        ),
        unreadCount,
      },
    });
  }),
);

notificationsRouter.patch(
  "/:id/read",
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid notification id");
    const result = await collections.notifications().updateOne(
      { _id: id, userId: maybeObjectId(req.user!.id)! },
      { $set: { read: true } },
    );
    if (result.matchedCount === 0) throw new ApiError(404, "Notification not found");
    res.json({ success: true, message: "Notification marked as read" });
  }),
);

notificationsRouter.patch(
  "/read-all",
  requireAuth,
  asyncHandler(async (req, res) => {
    await collections.notifications().updateMany(
      { userId: maybeObjectId(req.user!.id)!, read: false },
      { $set: { read: true } },
    );
    res.json({ success: true, message: "All notifications marked as read" });
  }),
);

notificationsRouter.delete(
  "/:id",
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = maybeObjectId(req.params.id);
    if (!id) throw new ApiError(400, "Invalid notification id");
    const result = await collections.notifications().deleteOne({
      _id: id,
      userId: maybeObjectId(req.user!.id)!,
    });
    if (result.deletedCount === 0) throw new ApiError(404, "Notification not found");
    res.json({ success: true, message: "Notification cleared" });
  }),
);

notificationsRouter.delete(
  "/",
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await collections.notifications().deleteMany({
      userId: maybeObjectId(req.user!.id)!,
    });
    res.json({
      success: true,
      message: "All notifications cleared",
      data: { deletedCount: result.deletedCount },
    });
  }),
);
