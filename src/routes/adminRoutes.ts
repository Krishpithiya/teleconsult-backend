import express from "express";
import {
  getPlatformStats,
  getAllUsers,
  toggleUserActive,
  verifyDoctorAdmin,
  getAdminDoctors,
  getAdminAppointments,
} from "../controllers/adminController";
import { protect, isAdmin } from "../middleware/authMiddleware";

const router = express.Router();

// All admin routes are protected + restricted to admin role
router.use(protect, isAdmin);

router.get("/stats",                          getPlatformStats);
router.get("/users",                          getAllUsers);
router.patch("/users/:userId/toggle-active",  toggleUserActive);
router.get("/doctors",                        getAdminDoctors);
router.patch("/doctors/:userId/verify",       verifyDoctorAdmin);
router.get("/appointments",                   getAdminAppointments);

export default router;