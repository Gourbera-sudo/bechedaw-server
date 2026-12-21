import { Router } from "express";
import { z } from "zod";
import { env } from "../../config/env.js";
import { collections, type ListingDoc } from "../../db/mongo.js";
import { enrichListings } from "../../services/enrich.js";
import { ApiError, asyncHandler, escapeRegex } from "../../utils/http.js";

export const aiRouter = Router();

const chatSchema = z.object({
  message: z.string().trim().min(2, "Please type a message").max(1000),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(2000),
      }),
    )
    .max(12)
    .optional(),
});

interface AssistantListing {
  id: string;
  title: string;
  price: number;
  condition: string;
  location: string;
  category: string;
  description: string;
  image: string | null;
  isFeatured: boolean;
}

function extractBudget(message: string): number | undefined {
  const normalized = message.replace(/,/g, "");
  const patterns = [
    /(?:under|below|less than|max(?:imum)?|budget(?: is| of)?|upto|up to|<=?)\s*(?:inr|rs\.?|₹|rupees?)?\s*(\d{2,9})/i,
    /(\d{2,9})\s*(?:inr|rs\.?|rupees?|₹)/i,
  ];
  for (const pattern of patterns) {
    const match = normalized.match(pattern);
    if (match) return Number(match[1]);
  }
  return undefined;
}

function extractKeywords(message: string): string[] {
  const stop = new Set([
    "i", "need", "want", "looking", "for", "a", "an", "the", "used", "new", "like", "under",
    "below", "budget", "in", "at", "with", "and", "or", "to", "buy", "find", "me", "some",
    "good", "best", "cheap", "please", "show", "any", "of", "is", "are", "can", "you",
    "inr", "rs", "rupee", "rupees", "less", "than", "max", "maximum", "upto", "up", "my", "near",
  ]);
  return [...new Set(
    message
      .toLowerCase()
      .replace(/[^a-z0-9\s-]/g, " ")
      .split(/\s+/)
      .filter((word) => word.length >= 2 && !stop.has(word) && !/^\d+$/.test(word)),
  )].slice(0, 8);
}

function toAssistantListing(listing: any): AssistantListing {
  return {
    id: listing.id,
    title: listing.title,
    price: listing.price,
    condition: listing.condition,
    location: listing.location,
    category: listing.category?.name ?? "Other",
    description: String(listing.description ?? "").slice(0, 220),
    image: listing.images?.[0] ?? null,
    isFeatured: Boolean(listing.isFeatured),
  };
}

async function fetchCandidateListings(message: string): Promise<AssistantListing[]> {
  const budget = extractBudget(message);
  const keywords = extractKeywords(message);

  const filter: Record<string, unknown> = { status: "approved", isDeleted: { $ne: true } };
  if (budget && budget > 0) {
    filter.price = { $lte: budget };
  }

  // Try a keyword search first so relevant products are included.
  let listings: ListingDoc[] = [];
  if (keywords.length > 0) {
    const regexes = keywords.map((k) => new RegExp(escapeRegex(k), "i"));
    listings = await collections
      .listings()
      .find({
        ...filter,
        $or: [
          { title: { $in: regexes } },
          { description: { $in: regexes } },
          { location: { $in: regexes } },
          { condition: { $in: regexes } },
        ],
      })
      .sort({ isFeatured: -1, views: -1 })
      .limit(16)
      .toArray();
  }

  if (listings.length === 0) {
    listings = await collections
      .listings()
      .find(filter)
      .sort({ isFeatured: -1, views: -1 })
      .limit(16)
      .toArray();
  }

  const enriched = await enrichListings(listings);
  return enriched.map(toAssistantListing);
}

function localFallbackReply(
  message: string,
  candidates: AssistantListing[],
  budget?: number,
): { reply: string; recommended: AssistantListing[] } {
  const lower = message.toLowerCase();

  const faqMatches: { test: RegExp; answer: string }[] = [
    {
      test: /(how.*(buy|purchase|order)|payment|pay|stripe|gateway)/i,
      answer:
        "To buy an item, open its listing page and click Buy Now, confirm your shipping address on checkout, and complete payment through our secure gateway. Your order is confirmed once the server verifies the payment, and the seller will ship it to you.",
    },
    {
      test: /(how.*sell|become a seller|list.*product|create.*listing)/i,
      answer:
        "To sell on Bechedaw, register as a seller or apply from your buyer dashboard (Become a Seller). Once an admin approves your seller account, create a listing from your seller dashboard. Every listing is reviewed by an admin before it goes live.",
    },
    {
      test: /(condition|refurbished|like[- ]new|used)/i,
      answer:
        "Listings show a condition badge: New, Like New, Used, or Refurbished. Sellers describe any flaws in the description — we recommend messaging/checking details before buying.",
    },
    {
      test: /(review|rating)/i,
      answer:
        "After your order is marked as delivered, you can leave one rating and review per order from your dashboard. Reviews help the community trust verified sellers.",
    },
    {
      test: /(refund|cancel)/i,
      answer:
        "Unpaid orders can be cancelled from your dashboard. For paid orders, contact support or an admin can process a refund through the admin dashboard.",
    },
  ];

  const matchedFaq = faqMatches.find((f) => f.test.test(message));
  if (matchedFaq && candidates.length === 0) {
    return { reply: matchedFaq.answer, recommended: [] };
  }

  if (candidates.length === 0) {
    const suffix = budget ? ` under ₹${budget.toLocaleString("en-IN")}` : "";
    return {
      reply: `I couldn't find any approved listings matching your request${suffix} right now. Try broadening your budget, choosing another category, or browsing all listings.`,
      recommended: [],
    };
  }

  const top = candidates.slice(0, 4);
  const priceNote = budget ? ` under ₹${budget.toLocaleString("en-IN")}` : "";
  const lines = top
    .map(
      (l) =>
        `• ${l.title} — ₹${l.price.toLocaleString("en-IN")} (${l.condition}, ${l.location})`,
    )
    .join("\n");
  const faqPart = matchedFaq ? `\n\n${matchedFaq.answer}` : "";
  return {
    reply: `Here are some pre-owned picks from Bechedaw${priceNote} that match what you're looking for:\n${lines}${faqPart}\n\nWould you like me to narrow this down by location or price?`,
    recommended: top,
  };
}

async function callGemini(
  message: string,
  candidates: AssistantListing[],
  history: { role: "user" | "assistant"; content: string }[],
): Promise<{ reply: string; recommendedIds: string[] }> {
  const systemInstruction = `You are Bechedaw Assistant, a helpful shopping assistant for Bechedaw.com, a community marketplace for pre-owned goods in India (currency INR, written ₹).
Rules:
- Recommend ONLY listings provided in the AVAILABLE_LISTINGS JSON. Never invent listings, IDs, prices, or availability.
- If no listing fits, say so honestly and suggest browsing categories or adjusting the budget.
- Help with platform FAQs: buyers browse, buy via secure payment gateway, sellers must be approved by an admin, listings are moderated, reviews can be left once per delivered order, refunds are handled by admins.
- Be concise, friendly, and format prices in INR (₹).
- Respond with strict JSON only in this shape: {"reply": string, "recommendedListingIds": string[]} using ids only from AVAILABLE_LISTINGS (max 4).`;

  const contents = [
    ...history.slice(-6).map((h) => ({
      role: h.role === "assistant" ? "model" : "user",
      parts: [{ text: h.content }],
    })),
    {
      role: "user",
      parts: [
        {
          text: `AVAILABLE_LISTINGS:\n${JSON.stringify(candidates)}\n\nUSER_MESSAGE:\n${message}`,
        },
      ],
    },
  ];

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    env.geminiModel,
  )}:generateContent?key=${encodeURIComponent(env.geminiApiKey)}`;

  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemInstruction }] },
      contents,
      generationConfig: {
        temperature: 0.4,
        maxOutputTokens: 700,
        responseMimeType: "application/json",
      },
    }),
    signal: AbortSignal.timeout(20000),
  });

  if (!response.ok) {
    throw new Error(`Gemini API responded with ${response.status}`);
  }
  const json = (await response.json()) as any;
  const text: string =
    json?.candidates?.[0]?.content?.parts?.map((p: any) => p.text).join("") ?? "";
  const cleaned = text.replace(/^```json\s*/i, "").replace(/```\s*$/i, "").trim();
  const parsed = JSON.parse(cleaned);
  return {
    reply: typeof parsed.reply === "string" ? parsed.reply : "",
    recommendedIds: Array.isArray(parsed.recommendedListingIds)
      ? parsed.recommendedListingIds.filter((id: unknown) => typeof id === "string")
      : [],
  };
}

aiRouter.post(
  "/assistant",
  asyncHandler(async (req, res) => {
    const body = chatSchema.parse(req.body ?? {});
    const candidates = await fetchCandidateListings(body.message);
    const budget = extractBudget(body.message);

    if (!env.geminiApiKey) {
      const fallback = localFallbackReply(body.message, candidates, budget);
      res.json({
        success: true,
        data: {
          reply: fallback.reply,
          listings: fallback.recommended,
          mode: "local",
        },
      });
      return;
    }

    try {
      const result = await callGemini(body.message, candidates, body.history ?? []);
      const byId = new Map(candidates.map((l) => [l.id, l]));
      const recommended = result.recommendedIds
        .map((id) => byId.get(id))
        .filter((l): l is AssistantListing => Boolean(l))
        .slice(0, 4);
      if (!result.reply) throw new Error("Empty AI response");
      res.json({
        success: true,
        data: { reply: result.reply, listings: recommended, mode: "gemini" },
      });
    } catch (error) {
      console.error("[ai] Gemini error, using local fallback:", error);
      const fallback = localFallbackReply(body.message, candidates, budget);
      res.json({
        success: true,
        data: {
          reply: fallback.reply,
          listings: fallback.recommended,
          mode: "local",
        },
      });
    }
  }),
);
