import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { connectDb } from "./db/mongo.js";

async function main() {
  await connectDb();
  const app = createApp();
  app.listen(env.port, () => {
    console.log(`Bechedaw API listening on port ${env.port} (${env.nodeEnv})`);
  });
}

main().catch((error) => {
  console.error("Failed to start server:", error);
  process.exit(1);
});
