import { Request, Response } from "express";
import mongoose from "mongoose";
import Prescription from "../models/Prescription";
import Appointment  from "../models/Appointment";
import { AuthRequest } from "../middleware/authMiddleware";

// ═══════════════════════════════════════════════════════════════════════════
//  DOCTOR — Create prescription after a completed appointment
//  POST /api/prescriptions
// ═══════════════════════════════════════════════════════════════════════════
export const createPrescription = async (
  req: AuthRequest,
  res: Response
): Promise<void> => {
  try {
    const doctorId = req.user?._id;
    const { appointmentId, diagnosis, medicines, advice, followUpDate } = req.body;

    if (!appointmentId || !diagnosis) {
      res.status(400).json({
        success: false,
        message: "appointmentId and diagnosis are required.",
      });
      return;
    }

    if (!mongoose.Types.ObjectId.isValid(appointmentId)) {
      res.status(400).json({ success: false, message: "Invalid appointmentId." });
      return;
    }

    // Verify appointment belongs to this doctor and is completed
    const appointment = await Appointment.findById(appointmentId);
    if (!appointment) {
      res.status(404).json({ success: false, message: "Appointment not found." });
      return;
    }

    if (appointment.doctor.toString() !== doctorId?.toString()) {
      res.status(403).json({ success: false, message: "Not authorized." });
      return;
    }

    if (appointment.status !== "completed") {
      res.status(400).json({
        success: false,
        message: "Prescription can only be created for completed appointments.",
      });
      return;
    }

    // Check if prescription already exists
    const existing = await Prescription.findOne({ appointment: appointmentId });
    if (existing) {
      res.status(409).json({
        success: false,
        message: "Prescription already exists for this appointment.",
      });
      return;
    }

    // Create prescription
    const prescription = await Prescription.create({
      appointment: appointmentId,
      patient:     appointment.patient,
      doctor:      doctorId,
      diagnosis,
      medicines:   medicines || [],
      advice:      advice    || "",
      followUpDate: followUpDate ? new Date(followUpDate) : undefined,
    });

    // Link prescription back to appointment
    await Appointment.findByIdAndUpdate(appointmentId, {
      prescription: prescription._id,
    });

    const populated = await Prescription.findById(prescription._id)
      .populate("patient", "name email phone")
      .populate("doctor",  "name email phone");

    res.status(201).json({
      success: true,
      message: "Prescription created successfully.",
      prescription: populated,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
//  PATIENT — Get all my prescriptions
//  GET /api/prescriptions/my
// ═══════════════════════════════════════════════════════════════════════════
export const getMyPrescriptions = async (
  req: AuthRequest,
  res: Response
): Promise<void> => {
  try {
    const { page = "1", limit = "10" } = req.query as {
      page?: string; limit?: string;
    };

    const pageNum  = Math.max(1, parseInt(page));
    const limitNum = Math.min(50, Math.max(1, parseInt(limit)));
    const skip     = (pageNum - 1) * limitNum;

    const [prescriptions, total] = await Promise.all([
      Prescription.find({ patient: req.user?._id })
        .populate("doctor",      "name email avatar")
        .populate("appointment", "appointmentDate slot day")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum),
      Prescription.countDocuments({ patient: req.user?._id }),
    ]);

    res.status(200).json({
      success: true,
      total,
      page: pageNum,
      totalPages: Math.ceil(total / limitNum),
      prescriptions,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
//  DOCTOR — Get prescriptions I created
//  GET /api/prescriptions/doctor/my
// ═══════════════════════════════════════════════════════════════════════════
export const getDoctorPrescriptions = async (
  req: AuthRequest,
  res: Response
): Promise<void> => {
  try {
    const { page = "1", limit = "10" } = req.query as {
      page?: string; limit?: string;
    };

    const pageNum  = Math.max(1, parseInt(page));
    const limitNum = Math.min(50, Math.max(1, parseInt(limit)));
    const skip     = (pageNum - 1) * limitNum;

    const [prescriptions, total] = await Promise.all([
      Prescription.find({ doctor: req.user?._id })
        .populate("patient",     "name email avatar phone")
        .populate("appointment", "appointmentDate slot day")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum),
      Prescription.countDocuments({ doctor: req.user?._id }),
    ]);

    res.status(200).json({
      success: true,
      total,
      page: pageNum,
      totalPages: Math.ceil(total / limitNum),
      prescriptions,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
//  SHARED — Get single prescription by ID
//  GET /api/prescriptions/:id
// ═══════════════════════════════════════════════════════════════════════════
export const getPrescriptionById = async (
  req: AuthRequest,
  res: Response
): Promise<void> => {
  try {
    const id = req.params.id as string;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ success: false, message: "Invalid ID." });
      return;
    }

    const prescription = await Prescription.findById(id)
      .populate("patient",     "name email phone avatar")
      .populate("doctor",      "name email phone avatar")
      .populate("appointment", "appointmentDate slot day consultationFee");

    if (!prescription) {
      res.status(404).json({ success: false, message: "Prescription not found." });
      return;
    }

    // Only patient or doctor involved can view
    const userId = req.user?._id.toString();
    const isPatient = prescription.patient._id.toString() === userId;
    const isDoctor  = prescription.doctor._id.toString()  === userId;
    const isAdmin   = req.user?.role === "admin";

    if (!isPatient && !isDoctor && !isAdmin) {
      res.status(403).json({ success: false, message: "Not authorized." });
      return;
    }

    res.status(200).json({ success: true, prescription });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
//  DOCTOR — Update prescription (only if created today)
//  PUT /api/prescriptions/:id
// ═══════════════════════════════════════════════════════════════════════════
export const updatePrescription = async (
  req: AuthRequest,
  res: Response
): Promise<void> => {
  try {
    const id = req.params.id as string;
    const doctorId = req.user?._id;
    const { diagnosis, medicines, advice, followUpDate } = req.body;

    const prescription = await Prescription.findById(id);
    if (!prescription) {
      res.status(404).json({ success: false, message: "Prescription not found." });
      return;
    }

    if (prescription.doctor.toString() !== doctorId?.toString()) {
      res.status(403).json({ success: false, message: "Not authorized." });
      return;
    }

    // Only allow edits within 24 hours of creation
    const hoursSinceCreation =
      (Date.now() - prescription.createdAt.getTime()) / (1000 * 60 * 60);
    if (hoursSinceCreation > 24) {
      res.status(400).json({
        success: false,
        message: "Prescriptions can only be edited within 24 hours of creation.",
      });
      return;
    }

    if (diagnosis)    prescription.diagnosis    = diagnosis;
    if (medicines)    prescription.medicines    = medicines;
    if (advice)       prescription.advice       = advice;
    if (followUpDate) prescription.followUpDate = new Date(followUpDate);

    await prescription.save();

    const populated = await Prescription.findById(id)
      .populate("patient", "name email phone")
      .populate("doctor",  "name email phone");

    res.status(200).json({
      success: true,
      message: "Prescription updated.",
      prescription: populated,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};