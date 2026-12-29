import { connectDatabase } from "./config/database.js";
import { env } from "./config/env.js";
import { createApp } from "./app.js";
import { seedDatabaseIfEmpty, runMaintenancePatches } from "./services/bootstrapService.js";

const app = createApp();

async function startServer() {
  await connectDatabase();
  await runMaintenancePatches();

  if (env.autoSeedDemo) {
    await seedDatabaseIfEmpty();
  }

  app.listen(env.port, () => {
    console.log(`Canteen backend running on http://localhost:${env.port}`);
  });
}

startServer().catch((error) => {
  console.error("Server startup failed:", error);
  process.exit(1);
});
