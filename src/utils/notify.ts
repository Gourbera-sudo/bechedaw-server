import { ObjectId } from "mongodb";
import { collections, maybeObjectId } from "../db/mongo.js";

export async function notify(
  userId: string | import("mongodb").ObjectId,
  title: string,
  message: string,
  type = "info",
  link?: string,
): Promise<void> {
  try {
    const objectId = maybeObjectId(userId);
    if (!objectId) return;
    await collections.notifications().insertOne({
      _id: new ObjectId(),
      userId: objectId,
      title,
      message,
      type,
      link,
      read: false,
      createdAt: new Date(),
    });
  } catch (error) {
    console.error("[notify] failed to create notification", error);
  }
}
