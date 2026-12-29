import { runCli } from "../services/priceCorrectionService.js";

// Loaded only after the arguments have been validated
async function loadDatabase() {
  const { sequelize } = await import("../config/database.js");
  const { Order } = await import("../models/Order.js");
  const { SystemSettings } = await import("../models/SystemSettings.js");
  return { sequelize, Order, SystemSettings };
}

async function run() {
  try {
    process.exitCode = await runCli(process.argv.slice(2), loadDatabase);
  } catch (error) {
    console.error("Error running pricing correction script:", error);
    process.exitCode = 1;
  }
}

await run();
