import {
  collections,
  maybeObjectId,
  type ListingDoc,
  type OrderDoc,
} from "../db/mongo.js";
import { serialize } from "../utils/http.js";

export async function enrichListings(listings: ListingDoc[]) {
  if (listings.length === 0) return [];

  const categoryIds = [...new Set(listings.map((l) => String(l.categoryId)))].map(
    (id) => maybeObjectId(id)!,
  );
  const sellerIds = [...new Set(listings.map((l) => String(l.sellerId)))].map(
    (id) => maybeObjectId(id)!,
  );

  const [categories, sellers, ratings] = await Promise.all([
    collections.categories().find({ _id: { $in: categoryIds } }).toArray(),
    collections.users().find({ _id: { $in: sellerIds } }).toArray(),
    collections
      .reviews()
      .aggregate([
        { $match: { sellerId: { $in: sellerIds } } },
        {
          $group: {
            _id: "$sellerId",
            avgRating: { $avg: "$rating" },
            reviewCount: { $sum: 1 },
          },
        },
      ])
      .toArray(),
  ]);

  const categoryMap = new Map(categories.map((c) => [String(c._id), c]));
  const sellerMap = new Map(sellers.map((s) => [String(s._id), s]));
  const ratingMap = new Map(ratings.map((r) => [String(r._id), r]));

  return listings.map((listing) => {
    const base = serialize(listing as unknown as Record<string, unknown>) as Record<string, any>;
    const category = categoryMap.get(String(listing.categoryId));
    const seller = sellerMap.get(String(listing.sellerId));
    const rating = ratingMap.get(String(listing.sellerId));
    return {
      ...base,
      categoryId: String(listing.categoryId),
      sellerId: String(listing.sellerId),
      category: category
        ? { id: String(category._id), name: category.name, image: category.image }
        : null,
      seller: seller
        ? {
            id: String(seller._id),
            name: seller.name,
            businessName: seller.businessName ?? null,
            profileImage: seller.profileImage ?? seller.image ?? null,
            address: seller.address ?? null,
            rating: rating ? Number(rating.avgRating.toFixed(2)) : 0,
            reviewCount: rating ? rating.reviewCount : 0,
          }
        : null,
      sellerRating: rating ? Number(rating.avgRating.toFixed(2)) : 0,
      sellerReviewCount: rating ? rating.reviewCount : 0,
    };
  });
}

export async function enrichOrders(orders: OrderDoc[]) {
  if (orders.length === 0) return [];

  const listingIds = [...new Set(orders.map((o) => String(o.listingId)))].map(
    (id) => maybeObjectId(id)!,
  );
  const userIds = [
    ...new Set(orders.flatMap((o) => [String(o.buyerId), String(o.sellerId)])),
  ].map((id) => maybeObjectId(id)!);
  const orderIds = orders.map((o) => o._id);

  const [listings, users, payments, reviews] = await Promise.all([
    collections.listings().find({ _id: { $in: listingIds } }).toArray(),
    collections.users().find({ _id: { $in: userIds } }).toArray(),
    collections.payments().find({ orderId: { $in: orderIds } }).sort({ createdAt: -1 }).toArray(),
    collections.reviews().find({ orderId: { $in: orderIds } }).toArray(),
  ]);

  const listingMap = new Map(listings.map((l) => [String(l._id), l]));
  const userMap = new Map(users.map((u) => [String(u._id), u]));
  const paymentMap = new Map<string, (typeof payments)[number]>();
  for (const payment of payments) {
    const key = String(payment.orderId);
    if (!paymentMap.has(key)) paymentMap.set(key, payment);
  }
  const reviewMap = new Map(reviews.map((r) => [String(r.orderId), r]));

  return orders.map((order) => {
    const base = serialize(order as unknown as Record<string, unknown>) as Record<string, any>;
    const listing = listingMap.get(String(order.listingId));
    const buyer = userMap.get(String(order.buyerId));
    const seller = userMap.get(String(order.sellerId));
    const payment = paymentMap.get(String(order._id));
    const review = reviewMap.get(String(order._id));
    return {
      ...base,
      buyerId: String(order.buyerId),
      sellerId: String(order.sellerId),
      listingId: String(order.listingId),
      listing: {
        id: String(order.listingId),
        title: listing?.title ?? order.listingTitle ?? "Listing unavailable",
        image: listing?.images?.[0] ?? order.listingImage ?? null,
        price: listing?.price ?? order.amount,
        condition: listing?.condition ?? null,
        location: listing?.location ?? null,
        status: listing?.status ?? null,
        isDeleted: Boolean(listing?.isDeleted),
      },
      buyer: buyer
        ? {
            id: String(buyer._id),
            name: buyer.name,
            email: buyer.email,
            profileImage: buyer.profileImage ?? buyer.image ?? null,
          }
        : { id: String(order.buyerId), name: order.buyerName ?? "Buyer", email: "" },
      seller: seller
        ? {
            id: String(seller._id),
            name: seller.name,
            businessName: seller.businessName ?? null,
            email: seller.email,
            profileImage: seller.profileImage ?? seller.image ?? null,
          }
        : {
            id: String(order.sellerId),
            name: order.sellerName ?? "Seller",
            businessName: null,
            email: "",
          },
      payment: payment
        ? (serialize(payment as unknown as Record<string, unknown>) as Record<string, any>)
        : null,
      review: review
        ? (serialize(review as unknown as Record<string, unknown>) as Record<string, any>)
        : null,
    };
  });
}
