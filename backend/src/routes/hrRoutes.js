import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import multer from "multer";
import { addUser, getUsers, removeUser, uploadOfflineOrders } from "../controllers/hrController.js";
import { requireAuth, requireRole } from "../middleware/authMiddleware.js";
import { ROLES } from "../config/constants.js";
import { AppError } from "../utils/AppError.js";

const router = express.Router();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
// 2 MB holds roughly 5,000 rows of the offline recovery template
const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
const upload = multer({
  dest: "uploads/", // Temporary storage for uploaded files
  // The parser rejects a file that reaches fileSize, so allow one extra byte
  limits: { fileSize: MAX_UPLOAD_BYTES + 1, files: 1, fields: 0 }
});

function uploadOfflineFile(req, res, next) {
  upload.single("file")(req, res, (error) => {
    if (!error) return next();

    if (error.code === "LIMIT_FILE_SIZE") {
      return next(new AppError("File is too large. The maximum size is 2 MB.", 413));
    }

    next(new AppError("Invalid upload. Send one Excel file only.", 400));
  });
}

router.get(
  "/users",
  requireAuth,
  requireRole(ROLES.hr),
  getUsers
);

router.post(
  "/users",
  requireAuth,
  requireRole(ROLES.hr),
  addUser
);

router.delete(
  "/users/:id",
  requireAuth,
  requireRole(ROLES.hr),
  removeUser
);

router.post(
  "/upload-offline",
  requireAuth,
  requireRole(ROLES.hr),
  uploadOfflineFile,
  uploadOfflineOrders
);

router.get("/download-template", (req, res) => {
  const filePath = path.join(__dirname, "..", "..", "public", "templates", "Offline_Recovery_Template.xlsx");
  res.download(filePath, "Offline_Recovery_Template.xlsx");
});

export default router;
