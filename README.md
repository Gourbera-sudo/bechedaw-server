# Bechedaw Server

Express + TypeScript + MongoDB API for the Bechedaw community marketplace. Authentication is hosted by the Next.js client via BetterAuth; this server verifies the short-lived JWTs issued by the client.

## Tech stack

- Node.js, TypeScript, Express 5
- MongoDB native driver
- Zod request validation
- Stripe Checkout (with an in-app sandbox gateway fallback)
- Google Gemini assistant (with a local rule-based fallback)

## Getting started

```bash
npm install
cp .env.example .env
npm run dev
```

The API listens on `http://localhost:5000` by default.

### Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the API with `tsx watch` |
| `npm start` | Start the API once |
| `npm run typecheck` | Type-check with `tsc --noEmit` |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm run seed` | Seed demo users, categories, listings, orders, payments, and reviews (idempotent) |

Seed users are created by the client's `npm run seed:auth`, then `npm run seed` attaches roles, listings, orders, and payments.

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `PORT` | No | API port (default `5000`) |
| `CLIENT_URL` | No | Public client URL used for redirects (default `http://localhost:3000`) |
| `MONGODB_URI` | Yes | MongoDB connection string |
| `MONGODB_DB` | No | Database name (default `bechedaw`) |
| `BETTER_AUTH_URL` | No | BetterAuth base URL on the client |
| `BETTER_AUTH_JWKS_URL` | No | JWKS endpoint used to verify client JWTs |
| `ADMIN_EMAILS` | No | Comma-separated admin emails |
| `ADMIN_PASSWORD` | No | Password printed/seeded for the admin demo account |
| `STRIPE_SECRET_KEY` | No | Enables Stripe Checkout when set; otherwise the sandbox gateway is used |
| `STRIPE_WEBHOOK_SECRET` | No | Signing secret for `POST /api/payments/stripe/webhook` |
| `STRIPE_CURRENCY` | No | Checkout currency (default `usd`) |
| `INR_TO_USD_RATE` | No | Conversion rate used to bill INR listing prices in Stripe (default `0.012`) |
| `GEMINI_API_KEY` | No | Enables Gemini replies when set; otherwise local fallback replies are used |
| `GEMINI_MODEL` | No | Gemini model name (default `gemini-2.5-flash`) |

## API overview

- `/api/health` — service health and active payment/AI providers
- `/api/users`, `/api/notifications` — profile, wishlist, and notification endpoints
- `/api/categories`, `/api/listings`, `/api/seller/listings`, `/api/admin/listings`
- `/api/orders`, `/api/seller/orders`, `/api/admin/orders`
- `/api/payments` — payment initiation, sandbox completion, Stripe return callback, and Stripe webhook
- `/api/reviews`, `/api/seller-applications`, `/api/admin/*`
- `/api/stats`, `/api/ai` — dashboard analytics and the marketplace assistant

## Payments

Every payment attempt is stored in the `payments` collection with `_id`, `orderId`, `transactionId` (unique), `amount`, `method`, `status` (`pending | paid | failed | refunded`), `gatewayResponse`, and `createdAt`.

- When `STRIPE_SECRET_KEY` is set, `POST /api/payments/initiate` creates a Stripe Checkout Session and returns its hosted URL.
- The return callback `GET /api/payments/stripe/callback` verifies the session and amount before marking the payment paid.
- Register `POST https://<server-host>/api/payments/stripe/webhook` with Stripe and set `STRIPE_WEBHOOK_SECRET` for server-side confirmation, expiry handling, and retries.
- When Stripe is not configured, the sandbox gateway (`/api/payments/sandbox/complete`) lets buyers simulate success or failure.
- Admin refunds mark paid payments `refunded` and restore the listing when no other paid order exists.
