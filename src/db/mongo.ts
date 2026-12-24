import { MongoClient, Db, Collection, ObjectId } from "mongodb";
import { env } from "../config/env.js";

export const mongoClient = new MongoClient(env.mongodbUri);
export const db: Db = mongoClient.db(env.mongodbDb);

export type Role = "admin" | "user" | "seller";
export type SellerStatus = "pending" | "approved" | "rejected";

export interface UserDoc {
  _id: ObjectId;
  name: string;
  email: string;
  image?: string | null;
  profileImage?: string;
  phone?: string;
  address?: string;
  role: Role;
  sellerStatus?: SellerStatus;
  businessName?: string;
  businessDescription?: string;
  isBanned?: boolean;
  isSuspended?: boolean;
  wishlist?: ObjectId[];
  createdAt?: Date;
  updatedAt?: Date;
  [key: string]: unknown;
}

export interface CategoryDoc {
  _id: ObjectId;
  name: string;
  description: string;
  image: string;
  isActive: boolean;
  createdAt: Date;
}

export type ListingCondition = "new" | "like-new" | "used" | "refurbished";
export type ListingStatus = "pending" | "approved" | "rejected" | "sold" | "active";

export interface ListingDoc {
  _id: ObjectId;
  title: string;
  description: string;
  images: string[];
  price: number;
  categoryId: ObjectId;
  condition: ListingCondition;
  location: string;
  sellerId: ObjectId;
  status: ListingStatus;
  isFeatured: boolean;
  views: number;
  isDeleted?: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type OrderStatus =
  | "pending"
  | "confirmed"
  | "shipped"
  | "delivered"
  | "cancelled"
  | "refunded";
export type PaymentStatus = "unpaid" | "paid" | "failed" | "refunded";
export type PaymentMethod = "online" | "cod";

export interface OrderDoc {
  _id: ObjectId;
  buyerId: ObjectId;
  sellerId: ObjectId;
  listingId: ObjectId;
  amount: number;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentMethod?: PaymentMethod;
  shippingAddress: string;
  listingTitle?: string;
  listingImage?: string;
  buyerName?: string;
  sellerName?: string;
  createdAt: Date;
  updatedAt: Date;
}

export type TransactionStatus = "pending" | "paid" | "failed" | "refunded";

export interface PaymentDoc {
  _id: ObjectId;
  orderId: ObjectId;
  transactionId: string;
  amount: number;
  method: string;
  status: TransactionStatus;
  gatewayResponse: unknown;
  createdAt: Date;
}

export interface ReviewDoc {
  _id: ObjectId;
  orderId: ObjectId;
  reviewerId: ObjectId;
  sellerId: ObjectId;
  listingId: ObjectId;
  rating: number;
  comment: string;
  createdAt: Date;
}

export interface SellerApplicationDoc {
  _id: ObjectId;
  userId: ObjectId;
  businessName: string;
  businessDescription: string;
  nidOrDocument: string;
  status: "pending" | "approved" | "rejected";
  reviewedBy?: ObjectId | null;
  reviewedAt?: Date | null;
  createdAt: Date;
}

export interface NotificationDoc {
  _id: ObjectId;
  userId: ObjectId;
  title: string;
  message: string;
  type: string;
  link?: string;
  read: boolean;
  createdAt: Date;
}

export const collections = {
  users: () => db.collection<UserDoc>("users"),
  categories: () => db.collection<CategoryDoc>("categories"),
  listings: () => db.collection<ListingDoc>("listings"),
  orders: () => db.collection<OrderDoc>("orders"),
  payments: () => db.collection<PaymentDoc>("payments"),
  reviews: () => db.collection<ReviewDoc>("reviews"),
  sellerApplications: () => db.collection<SellerApplicationDoc>("sellerApplications"),
  notifications: () => db.collection<NotificationDoc>("notifications"),
};

let connectPromise: Promise<void> | null = null;

export async function connectDb(): Promise<void> {
  if (!connectPromise) {
    connectPromise = (async () => {
      await mongoClient.connect();
      await mongoClient.db(env.mongodbDb).command({ ping: 1 });
      await ensureIndexes();
    })().catch((error) => {
      connectPromise = null;
      throw error;
    });
  }
  return connectPromise;
}

export async function ensureIndexes(): Promise<void> {
  await Promise.all([
    // The users collection indexes are managed by BetterAuth (users_email_uidx).
    collections.categories().createIndex({ name: 1 }, { unique: true }),
    collections.listings().createIndex({ status: 1, categoryId: 1, price: 1 }),
    collections.listings().createIndex({ sellerId: 1 }),
    collections.listings().createIndex({ title: "text", description: "text" }),
    collections.orders().createIndex({ buyerId: 1, createdAt: -1 }),
    collections.orders().createIndex({ sellerId: 1, createdAt: -1 }),
    collections.orders().createIndex({ listingId: 1 }),
    collections.payments().createIndex({ transactionId: 1 }, { unique: true }),
    collections.payments().createIndex({ orderId: 1 }),
    collections.reviews().createIndex({ orderId: 1 }, { unique: true }),
    collections.reviews().createIndex({ sellerId: 1 }),
    collections.sellerApplications().createIndex({ userId: 1 }),
    collections.notifications().createIndex({ userId: 1, createdAt: -1 }),
  ]);
}

export function toObjectId(value: unknown, field = "id"): ObjectId {
  if (value instanceof ObjectId) return value;
  if (typeof value === "string" && ObjectId.isValid(value)) {
    return new ObjectId(value);
  }
  throw new Error(`Invalid ${field}`);
}

export function maybeObjectId(value: unknown): ObjectId | null {
  if (value instanceof ObjectId) return value;
  if (typeof value === "string" && ObjectId.isValid(value)) {
    return new ObjectId(value);
  }
  return null;
}
