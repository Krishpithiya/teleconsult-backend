import express from "express";
import {
  bookAppointment,
  confirmAppointment,
  completeAppointment,
  cancelAppointment,
  getMyAppointmentsPatient,
  getMyAppointmentsDoctor,
  getAppointmentById,
  getAllAppointmentsAdmin,
  getVideoRoom,
} from "../controllers/appointmentController";
import {
  protect,
  isAdmin,
  isDoctor,
  isPatient,
  isDoctorOrPatient,
} from "../middleware/authMiddleware";

const router = express.Router();

// ── Patient routes ────────────────────────────────────────────────────────
router.post("/",          protect, isPatient, bookAppointment);
router.post("/book",      protect, isPatient, bookAppointment);
router.get("/my",         protect, isPatient, getMyAppointmentsPatient);

// ── Doctor routes ─────────────────────────────────────────────────────────
router.get("/doctor/my",          protect, isDoctor, getMyAppointmentsDoctor);
router.patch("/:id/confirm",      protect, isDoctor, confirmAppointment);
router.patch("/:id/complete",     protect, isDoctor, completeAppointment);

// ── Shared: patient + doctor + admin ─────────────────────────────────────
router.patch("/:id/cancel",   protect, cancelAppointment);
router.get("/:id/room",       protect, isDoctorOrPatient, getVideoRoom);
router.get("/:id",            protect, isDoctorOrPatient, getAppointmentById);

// ── Admin routes ──────────────────────────────────────────────────────────
router.get("/admin/all",  protect, isAdmin, getAllAppointmentsAdmin);

export default router;
