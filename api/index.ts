import type { IncomingMessage, ServerResponse } from "node:http";
import { app } from "../src/app.js";
import { connectDb } from "../src/db/mongo.js";

// Vercel calls this module directly. Disable its body parser so Stripe's raw
// webhook bytes reach express.raw() for signature verification.
export const config = {
  api: {
    bodyParser: false,
  },
};

let appPromise: Promise<typeof app> | null = null;

function getApp(): Promise<typeof app> {
  if (!appPromise) {
    appPromise = connectDb()
      .then(() => app)
      .catch((error) => {
        appPromise = null;
        throw error;
      });
  }
  return appPromise;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const ready = await getApp();
  return ready(req as never, res as never);
}
