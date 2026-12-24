# Bechedaw Server

**Project:** Bechedaw.com — Community Buy & Sell Marketplace  
**Repository:** `bechedaw-server` (Express + TypeScript API)

## Purpose

The Bechedaw server is the REST API that powers the Bechedaw.com community marketplace. It manages users, categories, listings, orders, payments, reviews, seller applications, notifications, dashboard analytics, and the AI assistant. Authentication is hosted by the Next.js client via BetterAuth, and this server verifies the short-lived JWTs issued by the client against its JWKS endpoint.

## Live URLs

| Service | URL |
| --- | --- |
| API server | https://bechedaw-server-kappa.vercel.app |
| API health check | https://bechedaw-server-kappa.vercel.app/api/health |
| Client (web app) | https://bechedaw-client-two.vercel.app |
| Local development | http://localhost:5000 |

## Key features

- **Authentication & authorization:** verifies BetterAuth JWT access tokens via JWKS, with role-based access for buyers, sellers, and admins plus seller approval checks.
- **Users:** profile management, wishlist, role/seller status fields, and admin user controls (ban, suspend, promote).
- **Categories:** public category listing with admin create/update/delete moderation.
- **Listings:** public browse with search, category/price/condition/location filters, sorting (oldest/newest with stable tie-breaking), pagination, view counts, featured listings, seller ownership controls, and admin approval/rejection.
- **Orders:** buyer checkout/order creation with online payment or Cash on Delivery (`paymentMethod: "online" | "cod"`), buyer/seller/admin order views, seller status updates (including shipping COD orders before cash collection), buyer cancellation (which fails unpaid payment attempts and releases COD listings), and admin refunds.
- **Payments:** payment transaction records with unique `transactionId`, Stripe Checkout session creation, verified Stripe return callback, Stripe webhook handling (`checkout.session.completed`, `async_payment_succeeded`, `async_payment_failed`, `expired` with signature verification and idempotency), sandbox gateway fallback, Cash on Delivery transactions settled on delivery confirmation, and admin transaction listing.
- **Reviews:** buyer reviews tied to orders with seller review listings and admin moderation.
- **Seller applications:** buyer-to-seller applications with admin approval/rejection workflow.
- **Notifications:** per-user notifications with mark-read, per-item delete, and clear-all endpoints.
- **Analytics:** dashboard stats for buyers, sellers, and admins.
- **AI assistant:** Google Gemini-powered marketplace assistant with a local rule-based fallback.
- **Seeding:** idempotent seed script for demo categories, listings, orders, payments, and reviews.
- **Deployment ready:** runs locally with Express and on Vercel as a serverless Node function (`api/index.ts` + `vercel.json`), with CORS configured for production and preview client deployments.

## Test credentials

Seed users with the client's `npm run seed:auth`, then run `npm run seed` here to attach roles, listings, orders, and payments. The production demo database uses the same credentials.

| Role | Email | Password |
| --- | --- | --- |
| Admin | `admin@bechedaw.com` | `Admin@123` |
| Buyer | `buyer@bechedaw.com` | `Buyer@123` |
| Seller | `seller@bechedaw.com` | `Seller@123` |

Additional seeded accounts:

| Role | Email | Password |
| --- | --- | --- |
| Seller (second store) | `seller2@bechedaw.com` | `Seller@1234` |
| Pending seller | `pending@bechedaw.com` | `Pending@123` |

## npm packages used

| Package | Version | Purpose |
| --- | --- | --- |
| `express` | ^5.3.0 | HTTP server and routing |
| `cors` | ^2.8.6 | Cross-origin resource sharing |
| `dotenv` | ^18.0.10 | Loads environment variables from `.env` |
| `mongodb` | ^7.10.1 | Native MongoDB driver and collections |
| `stripe` | ^23.4.0 | Stripe Checkout, session retrieval, and webhook verification |
| `jose` | ^6.3.1 | JWT verification against the client's JWKS endpoint |
| `zod` | ^4.6.7 | Request body validation |
| `tsx` | ^4.23.16 | Runs TypeScript directly in dev/start/seed scripts |
| `typescript` | ^5.9.3 | TypeScript compiler and type checking |
| `@types/node` | ^26.6.12 | Node.js type definitions |
| `@types/express` | ^5.0.6 | Express type definitions |
| `@types/cors` | ^2.8.19 | CORS middleware type definitions |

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
| `npm run build` | Compile TypeScript with `tsc` |
| `npm run seed` | Seed demo categories, listings, orders, payments, and reviews (idempotent) |

Seed users are created by the client's `npm run seed:auth`, then `npm run seed` attaches roles, listings, orders, and payments.

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `PORT` | No | API port (default `5000`) |
| `CLIENT_URL` | No | Public client URL used for redirects and CORS (default `http://localhost:3000`) |
| `MONGODB_URI` | Yes | MongoDB connection string |
| `MONGODB_DB` | No | Database name (default `bechedaw`) |
| `BETTER_AUTH_URL` | No | BetterAuth base URL on the client (issuer/audience of JWTs) |
| `BETTER_AUTH_JWKS_URL` | No | JWKS endpoint used to verify client JWTs |
| `ADMIN_EMAILS` | No | Comma-separated admin emails |
| `ADMIN_PASSWORD` | No | Password printed/seeded for the admin demo account |
| `STRIPE_SECRET_KEY` | No | Enables Stripe Checkout when set; otherwise the sandbox gateway is used |
| `STRIPE_WEBHOOK_SECRET` | No | Signing secret for `POST /api/payments/stripe/webhook` |
| `STRIPE_CURRENCY` | No | Checkout currency (default `usd`) |
| `INR_TO_USD_RATE` | No | Conversion rate used to bill INR listing prices in Stripe (default `0.012`) |
| `GEMINI_API_KEY` | No | Enables Gemini replies when set; otherwise local fallback replies are used |
| `GEMINI_MODEL` | No | Gemini model name (default `gemini-2.5-flash`) |

Never commit real secrets — `.env` is gitignored; set production values in the Vercel project environment variables.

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
- Cash on Delivery orders are created by `POST /api/orders` with `paymentMethod: "cod"`: the listing is reserved (`status: "sold"`), the order is confirmed with `paymentStatus: "unpaid"`, and a pending payment record with `method: "cod"` is created. Sellers can ship confirmed COD orders; when delivery is confirmed, the COD payment is marked `paid` and cash collection is recorded. Cancelling a COD order before delivery marks the COD payment `failed` and restores the listing to `approved`.
- Admin refunds mark paid payments `refunded` and restore the listing when no other paid order exists.
