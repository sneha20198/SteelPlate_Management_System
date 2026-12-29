// Safe price correction for offline (EXCEL) orders.
// No database modules are imported here, so arguments can be validated first.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Op } from "sequelize";

export const FINANCIAL_FIELDS = [
  "price", "originalPrice", "companyContribution", "payableAmount", "totalAmount", "pendingAmount"
];
const ELIGIBLE_PAYMENT_STATUSES = ["pending", "pending_excel"];
const ELIGIBLE_STATUSES = ["confirmed", "served"];
const MEAL_TYPES = ["breakfast", "lunch", "snacks"];
const USAGE = "Usage: --from=YYYY-MM-DD --to=YYYY-MM-DD [--apply]";

const round = (value) => Number(value.toFixed(2));
const isAmount = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0;
const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

function isCalendarDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

export function parseArgs(argv) {
  const options = { apply: false };

  for (const arg of argv) {
    const match = /^--(from|to)=(.*)$/.exec(arg);
    if (arg === "--apply" && !options.apply) options.apply = true;
    else if (match && options[match[1]] === undefined) options[match[1]] = match[2];
    else throw new Error(`Unknown or repeated argument '${arg}'. ${USAGE}`);
  }

  for (const name of ["from", "to"]) {
    if (!options[name]) throw new Error(`Missing --${name}. ${USAGE}`);
    if (!isCalendarDate(options[name])) throw new Error(`Invalid date for --${name}: '${options[name]}'.`);
  }
  if (options.from > options.to) throw new Error("--from cannot be after --to.");

  return options;
}

// Read only. getSystemSettings() is avoided because it can create or overwrite settings.
async function readRolePricing(SystemSettings, transaction) {
  const settings = await SystemSettings.findOne({ where: { key: "default" }, raw: true, transaction });
  const rolePricing = settings?.rolePricing;

  if (!isObject(rolePricing) || !Object.keys(rolePricing).length) {
    throw new Error("Role pricing settings are missing. Nothing was changed.");
  }

  for (const [category, pricing] of Object.entries(rolePricing)) {
    const validPrices = isObject(pricing) &&
      MEAL_TYPES.every((meal) => pricing[meal] === undefined || isAmount(pricing[meal]));
    if (!validPrices || !isAmount(pricing.subsidy) || pricing.subsidy > 1) {
      throw new Error(`Invalid pricing settings for '${category}'. Nothing was changed.`);
    }
  }

  return rolePricing;
}

// Returns the values current pricing gives, or the reason they can't be worked out
function calculate(order, rolePricing) {
  const category = order.requesterCategory;
  const isGuest = !category || category === "Special Guest (Offline)" ||
    String(order.requesterId || "").toUpperCase().includes("GUEST");

  if (isGuest) return { reason: "zero payable amount (guest order)" };
  if (!MEAL_TYPES.includes(order.mealType)) return { reason: `unknown meal type '${order.mealType}'` };
  if (!Object.hasOwn(rolePricing, category)) return { reason: `unknown category '${category}'` };

  const pricing = rolePricing[category];
  if (pricing[order.mealType] === undefined) return { reason: `missing price for '${category}' ${order.mealType}` };
  if (!Number.isInteger(order.quantity) || order.quantity < 1) return { reason: "invalid quantity" };

  const price = round(pricing[order.mealType]);
  const originalPrice = round(price * order.quantity);
  const companyContribution = round(originalPrice * pricing.subsidy);
  const payableAmount = round(originalPrice - companyContribution);

  if (payableAmount <= 0) return { reason: "zero payable amount" };

  return {
    values: {
      price, originalPrice, companyContribution, payableAmount,
      totalAmount: originalPrice, pendingAmount: payableAmount
    }
  };
}

function exclusionReason(order) {
  if (order.status === "cancelled") return "cancelled";
  if (!ELIGIBLE_PAYMENT_STATUSES.includes(order.paymentStatus)) return `payment status '${order.paymentStatus}'`;
  if (order.status === "not_taken") return "not_taken: manual review needed";
  if (!ELIGIBLE_STATUSES.includes(order.status)) return `order status '${order.status}'`;
  if (Number.parseFloat(order.paidAmount) !== 0 || order.paidAt || order.paymentReference || order.paymentMethod) {
    return "has payment evidence";
  }
  return null;
}

export function planCorrections(orders, rolePricing) {
  const changes = [];
  const skipped = [];
  const warnings = [];
  let unchanged = 0;

  for (const order of [...orders].sort((a, b) => a.id - b.id)) {
    const excluded = exclusionReason(order);
    const { values, reason } = calculate(order, rolePricing);

    if (excluded || reason) {
      skipped.push({
        id: order.id,
        reason: excluded || reason,
        storedPayable: order.payableAmount,
        currentPricingPayable: values?.payableAmount
      });
      continue;
    }

    if (Number.parseFloat(order.pendingAmount) !== Number.parseFloat(order.payableAmount)) {
      warnings.push({ id: order.id, warning: "pendingAmount differs from payableAmount" });
    }

    const hasChanged =
      Number.parseFloat(order.price) !== values.price ||
      Number.parseFloat(order.originalPrice) !== values.originalPrice ||
      Number.parseFloat(order.companyContribution) !== values.companyContribution ||
      Number.parseFloat(order.payableAmount) !== values.payableAmount ||
      Number.parseFloat(order.totalAmount) !== values.totalAmount ||
      Number.parseFloat(order.pendingAmount) !== values.pendingAmount;

    if (!hasChanged) {
      unchanged++;
      continue;
    }

    changes.push({
      id: order.id,
      status: order.status,
      paymentStatus: order.paymentStatus,
      old: Object.fromEntries(FINANCIAL_FIELDS.map((field) => [field, order[field]])),
      new: values
    });
  }

  return { changes, skipped, warnings, unchanged };
}

// Creates a new owner-only file and reads it back. Throws if either step fails.
export function writeBeforeImage(directory, record) {
  // The mode applies only to directories created here; existing ones are never changed
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });

  // lstat, so a symbolic link is rejected instead of followed
  const info = fs.lstatSync(directory);
  if (!info.isDirectory() || info.uid !== process.getuid?.() || (info.mode & 0o077) !== 0) {
    throw new Error(`Unsafe recovery directory: ${directory}. It must be a real directory, ` +
      "owned by you, with no group or other permissions. Nothing was changed.");
  }

  const stamp = record.createdAt.replace(/[:.]/g, "-");
  const file = path.join(directory, `price-correction-${stamp}-${record.executionId}.json`);
  const content = JSON.stringify(record, null, 2);
  const handle = fs.openSync(file, "wx", 0o600); // "wx" never overwrites

  try {
    fs.writeFileSync(handle, content);
    fs.fsyncSync(handle);
  } finally {
    fs.closeSync(handle);
  }

  if (fs.readFileSync(file, "utf8") !== content) {
    throw new Error(`Before-image verification failed: ${file}`);
  }

  return file;
}

export async function correctPrices(
  { from, to, apply },
  { sequelize, Order, SystemSettings },
  { directory = path.join(os.homedir(), "steelplate-price-corrections"), save = writeBeforeImage, log = console.log } = {}
) {
  const where = { source: "EXCEL", date: { [Op.between]: [from, to] } };

  if (!apply) {
    const rolePricing = await readRolePricing(SystemSettings);
    const orders = await Order.findAll({ where, order: [["id", "ASC"]], raw: true });
    return planCorrections(orders, rolePricing);
  }

  // Managed transaction: any error rolls back every update. There is no retry.
  return sequelize.transaction(async (transaction) => {
    const rolePricing = await readRolePricing(SystemSettings, transaction);
    const orders = await Order.findAll({
      where: {
        ...where,
        paymentStatus: { [Op.in]: ELIGIBLE_PAYMENT_STATUSES },
        status: { [Op.in]: ELIGIBLE_STATUSES }
      },
      order: [["id", "ASC"]],
      raw: true,
      transaction,
      lock: transaction.LOCK.UPDATE
    });
    const plan = planCorrections(orders, rolePricing);

    if (!plan.changes.length) return plan;

    const beforeImage = await save(directory, {
      executionId: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      from,
      to,
      orders: plan.changes
    });
    log(`Before-image written: ${beforeImage}`);

    for (const change of plan.changes) {
      await Order.update(change.new, { where: { id: change.id }, fields: FINANCIAL_FIELDS, transaction });
    }

    return { ...plan, beforeImage };
  });
}

// Returns the process exit code
export async function runCli(argv, loadDatabase, { log = console.log, logError = console.error, ...settings } = {}) {
  let database;

  try {
    const options = parseArgs(argv);
    database = await loadDatabase();
    await database.sequelize.authenticate();

    if (options.apply) log("APPLY mode. The backend must be stopped until this finishes.");
    const result = await correctPrices(options, database, { ...settings, log });

    for (const change of result.changes) {
      log(`Order ${change.id}: ${JSON.stringify(change.old)} -> ${JSON.stringify(change.new)}`);
    }
    for (const item of result.skipped) log(`Skipped ${JSON.stringify(item)}`);
    for (const item of result.warnings) log(`Warning ${JSON.stringify(item)}`);

    log(`${options.apply ? "Updated" : "PREVIEW, nothing written. Would update"} ${result.changes.length} orders; ` +
      `skipped ${result.skipped.length}; unchanged ${result.unchanged}.`);
    return 0;
  } catch (error) {
    logError("Price correction failed:", error.message);
    return 1;
  } finally {
    if (database) await database.sequelize.close();
  }
}
