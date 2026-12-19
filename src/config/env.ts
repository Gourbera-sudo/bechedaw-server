import "dotenv/config";

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  port: Number(process.env.PORT ?? 5000),
  clientUrl: (process.env.CLIENT_URL ?? "http://localhost:3000").replace(/\/$/, ""),
  mongodbUri: required("MONGODB_URI"),
  mongodbDb: process.env.MONGODB_DB ?? "bechedaw",
  betterAuthUrl: (process.env.BETTER_AUTH_URL ?? "http://localhost:3000").replace(/\/$/, ""),
  betterAuthJwksUrl: process.env.BETTER_AUTH_JWKS_URL ?? "http://localhost:3000/api/auth/jwks",
  adminEmails: (process.env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean),
  stripeSecretKey: process.env.STRIPE_SECRET_KEY ?? "",
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET ?? "",
  stripeCurrency: process.env.STRIPE_CURRENCY ?? "usd",
  bdtToUsdRate: Number(process.env.BDT_TO_USD_RATE ?? 0.0085),
  geminiApiKey: process.env.GEMINI_API_KEY ?? "",
  geminiModel: process.env.GEMINI_MODEL ?? "gemini-2.5-flash",
  isProduction: process.env.NODE_ENV === "production",
};
