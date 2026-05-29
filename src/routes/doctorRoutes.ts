import express from "express";
import {
  upsertDoctorProfile,
  getMyDoctorProfile,
  getDoctorById,
  searchDoctors,
  updateAvailableSlots,
  getDoctorSlots,
  verifyDoctor,
  getAllDoctorsAdmin,
} from "../controllers/doctorController";
import { protect, isAdmin, isDoctor } from "../middleware/authMiddleware";

const router = express.Router();

// ── Public routes (no login needed) ──────────────────────────────────────
router.get("/",                   searchDoctors);          // Search doctors
router.get("/:userId",            getDoctorById);          // Doctor public profile
router.get("/:userId/slots",      getDoctorSlots);         // Get doctor slots

// ── Doctor-only routes ────────────────────────────────────────────────────
router.post("/profile",           protect, isDoctor, upsertDoctorProfile);
router.get("/profile/me",         protect, isDoctor, getMyDoctorProfile);
router.put("/slots",              protect, isDoctor, updateAvailableSlots);

// ── Admin-only routes ─────────────────────────────────────────────────────
router.get("/admin/all",          protect, isAdmin, getAllDoctorsAdmin);
router.patch("/:userId/verify",   protect, isAdmin, verifyDoctor);

export default router;