import express from "express";
import {
  createPrescription,
  getMyPrescriptions,
  getDoctorPrescriptions,
  getPrescriptionById,
  updatePrescription,
} from "../controllers/prescriptionController";
import { protect, isDoctor, isPatient } from "../middleware/authMiddleware";

const router = express.Router();

// Doctor routes
router.post("/",           protect, isDoctor,  createPrescription);
router.get("/doctor/my",   protect, isDoctor,  getDoctorPrescriptions);
router.put("/:id",         protect, isDoctor,  updatePrescription);

// Patient routes
router.get("/my",          protect, isPatient, getMyPrescriptions);

// Shared (patient + doctor + admin)
router.get("/:id",         protect,            getPrescriptionById);

export default router;