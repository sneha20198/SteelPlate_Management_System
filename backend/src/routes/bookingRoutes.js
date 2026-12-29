import { Router } from "express";
import {
  handleAddReview,
  handleBulkOrder,
  handleDashboard,
  handleEmployeeSummary,
  handleEmployeePayments,
  handleGenerateReport,
  handleHrSummary,
  handleMonthlyOrder,
  handlePlaceOrder,
  handleReviews,
  handleRespondToReview,
  handleSettleEmployeePayments,
  handleSettings,
  handleStaffView,
  handleUpdateMealConfig,
  handleUpdateMenu,
  handleUpdateRolePricing,
  handleSpecialOrder,
  handleGetSpecialOrders,
  handleVerifyToken,
  handleCancelOrder,
  handleUpdateOrderQuantity,
  handleGetPendingPaymentsSummary,
  handleBulkSettlePayments
} from "../controllers/bookingController.js";
import { handleHrReportExport } from "../controllers/reportController.js";
import { requireAuth, requireRole } from "../middleware/authMiddleware.js";
import { validateBody } from "../middleware/validationMiddleware.js";
import { AppError } from "../utils/AppError.js";

const router = Router();

// Self orders: whole numbers only, with the same limits as the booking form.
// Larger quantities must go through the HR-only bulk route.
function validateSelfOrderQuantity(req, _res, next) {
  const quantity = Number(req.body.quantity);
  const max = req.user.role === "visitor" ? 5 : 10;

  if (!Number.isInteger(quantity) || quantity < 1 || quantity > max) {
    return next(new AppError(`Quantity must be a whole number from 1 to ${max}.`, 422));
  }

  next();
}

router.get("/dashboard", requireAuth, handleDashboard);
router.get("/settings", requireAuth, handleSettings);
router.post("/orders/special", requireAuth, requireRole("hr"), validateBody([
  { field: "date", required: true },
  { field: "mealType", required: true },
  { field: "guestName", required: true },
  { field: "quantity", required: true, min: 1 },
  { field: "hostName", required: false }
]), handleSpecialOrder);
router.get("/orders/special", requireAuth, requireRole("hr"), handleGetSpecialOrders);
router.post("/orders/cancel", requireAuth, validateBody([
  { field: "tokenNumber", required: true }
]), handleCancelOrder);
router.post("/orders", requireAuth, validateBody([
  { field: "date", required: true },
  { field: "mealType", required: true },
  { field: "quantity", required: true, min: 1 }
]), validateSelfOrderQuantity, handlePlaceOrder);
router.post("/orders/monthly", requireAuth, requireRole("employee", "hr"), validateBody([
  { field: "startDate", required: true },
  { field: "endDate", required: true },
  { field: "mealType", required: true }
]), handleMonthlyOrder);
router.post("/orders/bulk", requireAuth, requireRole("hr"), validateBody([
  { field: "date", required: true },
  { field: "mealType", required: true },
  { field: "quantity", required: true, min: 11, message: "Bulk quantity must be more than 10." },
  { field: "note", required: true }
]), handleBulkOrder);
router.get("/employee/:requesterId/summary", requireAuth, requireRole("employee", "hr"), handleEmployeeSummary);
router.get("/employee/:requesterId/payments", requireAuth, requireRole("employee", "hr"), handleEmployeePayments);
router.post("/employee/:requesterId/payments/settle", requireAuth, requireRole("employee", "hr"), validateBody([
  { field: "months", required: true }
]), handleSettleEmployeePayments);
router.get("/hr/summary", requireAuth, requireRole("hr"), handleHrSummary);
router.get("/hr/payments/pending", requireAuth, requireRole("hr"), handleGetPendingPaymentsSummary);
router.post("/hr/payments/settle-bulk", requireAuth, requireRole("hr"), validateBody([
  { field: "month", required: true },
  { field: "requesterIds", required: true }
]), handleBulkSettlePayments);
router.get("/hr/reports", requireAuth, requireRole("hr"), handleGenerateReport);
router.get("/hr/export", requireAuth, requireRole("hr"), handleHrReportExport);
router.get("/staff/orders", requireAuth, requireRole("staff"), handleStaffView);
router.post("/staff/verify-token", requireAuth, requireRole("staff", "employee", "hr", "visitor"), validateBody([
  { field: "tokenNumber", required: true }
]), handleVerifyToken);
router.put("/staff/meal-config", requireAuth, requireRole("staff", "hr"), validateBody([
  { field: "mealConfig", required: true }
]), handleUpdateMealConfig);
router.get("/reviews", requireAuth, handleReviews);
router.post("/reviews", requireAuth, requireRole("employee", "hr"), validateBody([
  { field: "tokenNumber", required: true },
  { field: "rating", required: true, min: 1 },
  { field: "comment", required: true }
]), handleAddReview);

router.post("/reviews/:id/respond", requireAuth, requireRole("hr"), validateBody([
  { field: "response", required: true }
]), handleRespondToReview);

router.put("/staff/role-pricing", requireAuth, requireRole("hr"), validateBody([
  { field: "rolePricing", required: true }
]), handleUpdateRolePricing);


router.patch("/orders/:id/quantity", requireAuth, requireRole("hr"), handleUpdateOrderQuantity);

export default router;



