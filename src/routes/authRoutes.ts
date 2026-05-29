import express from "express";
import {
  register,
  login,
  logout,
  getMe,
  updatePassword,
  checkEmailForReset,
  resetPassword,
} from "../controllers/authController";
import { protect, isAdmin } from "../middleware/authMiddleware";

const router = express.Router();

// Public routes
router.post("/register", register);
router.post("/login", login);
router.post("/logout", logout);

// Forgot / Reset password (public — no auth needed)
router.post("/forgot-password/check", checkEmailForReset);
router.post("/reset-password", resetPassword);

// Admin-only route
router.post("/register-admin", protect, isAdmin, register);

// Protected routes (need valid JWT)
router.get("/me", protect, getMe);
router.put("/update-password", protect, updatePassword);

export default router;
