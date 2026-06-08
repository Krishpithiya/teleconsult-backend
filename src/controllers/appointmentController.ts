import { Request, Response } from "express";
import mongoose from "mongoose";
import Appointment, { AppointmentStatus } from "../models/Appointment";
import DoctorProfile from "../models/DoctorProfile";
import User from "../models/User";
import { AuthRequest } from "../middleware/authMiddleware";
import { sendNotification } from "../socket/notificationService";
import { io } from "../app";

// ─── Helper: get day name from a Date object ──────────────────────────────
const VALID_DAYS = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];

const parseDateOnly = (value: string): Date | null => {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(year, month - 1, day, 12, 0, 0, 0);

  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return null;
  }

  return parsed;
};

const getDayName = (date: Date): string => {
  return VALID_DAYS[date.getDay() === 0 ? 6 : date.getDay() - 1];
};

const normalizeDayName = (value?: string): string | undefined => {
  if (!value) return undefined;
  const lower = value.trim().toLowerCase();
  return VALID_DAYS.find((day) => day.toLowerCase() === lower);
};

const getDateRange = (date: Date) => {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(start.getDate() + 1);
  return { start, end };
};

// ═══════════════════════════════════════════════════════════════════════════
//  PATIENT — Book an appointment
//  POST /api/appointments/book
// ═══════════════════════════════════════════════════════════════════════════
export const bookAppointment = async (
  req: AuthRequest,
  res: Response
): Promise<void> => {
  // Use a session for atomic slot-locking + appointment creation
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const patientId = req.user?._id;
    const {
      doctorId,
      appointmentDate,
      slotId,
      slotStartTime,
      slotEndTime,
      patientNote,
    } = req.body;

    // ── 1. Validate inputs ────────────────────────────────────────────────
    if (!doctorId || !appointmentDate || (!slotId && (!slotStartTime || !slotEndTime))) {
      await session.abortTransaction();
      res.status(400).json({
        success: false,
        message: "doctorId, appointmentDate and slotId or slot time are required.",
      });
      return;
    }

    if (!mongoose.Types.ObjectId.isValid(doctorId)) {
      await session.abortTransaction();
      res.status(400).json({ success: false, message: "Invalid doctorId." });
      return;
    }

    // ── 2. Check doctor exists and is verified ────────────────────────────
    const doctorUser = await User.findById(doctorId);
    if (!doctorUser || doctorUser.role !== "doctor") {
      await session.abortTransaction();
      res.status(404).json({ success: false, message: "Doctor not found." });
      return;
    }

    if (!doctorUser.isVerified) {
      await session.abortTransaction();
      res.status(403).json({
        success: false,
        message: "This doctor is not verified yet.",
      });
      return;
    }

    // ── 3. Get doctor profile ─────────────────────────────────────────────
    const doctorProfile = await DoctorProfile.findOne({
      user: doctorId,
    }).session(session);

    if (!doctorProfile) {
      await session.abortTransaction();
      res.status(404).json({
        success: false,
        message: "Doctor profile not found.",
      });
      return;
    }

    // ── 4. Parse date and find day ────────────────────────────────────────
    const parsedDate = parseDateOnly(appointmentDate);
    if (!parsedDate) {
      await session.abortTransaction();
      res.status(400).json({
        success: false,
        message: "Invalid appointmentDate format. Use YYYY-MM-DD.",
      });
      return;
    }

    // Reject past dates
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (parsedDate < today) {
      await session.abortTransaction();
      res.status(400).json({
        success: false,
        message: "Appointment date cannot be in the past.",
      });
      return;
    }

    const dayName = getDayName(parsedDate);
    console.log("[appointments:book] date/day", {
      doctorId,
      selectedDate: appointmentDate,
      parsedDate,
      calculatedDayName: dayName,
      doctorProfile: {
        isProfileComplete: doctorProfile.isProfileComplete,
        availableDays: doctorProfile.availableDays?.map((d: any) => ({
          day: d.day,
          slots: d.slots?.length || 0,
        })),
      },
    });

    // ── 5. Find the day in doctor's schedule ──────────────────────────────
    const daySchedule = doctorProfile.availableDays.find(
      (d) => normalizeDayName(d.day) === dayName
    );
    console.log("[appointments:book] matched day", {
      calculatedDayName: dayName,
      matchedDayObject: daySchedule
        ? { day: daySchedule.day, slots: daySchedule.slots?.length || 0 }
        : null,
    });

    if (!daySchedule) {
      await session.abortTransaction();
      res.status(400).json({
        success: false,
        message: `Doctor is not available on ${dayName}.`,
      });
      return;
    }

    // ── 6. Find and lock the slot ─────────────────────────────────────────
    const slot = daySchedule.slots.find((s: any) => {
      const idMatches = slotId && s._id?.toString() === slotId.toString();
      const timeMatches =
        slotStartTime &&
        slotEndTime &&
        s.startTime === slotStartTime &&
        s.endTime === slotEndTime;

      return idMatches || timeMatches;
    });
    console.log("[appointments:book] matched slot", {
      requestedSlotId: slotId,
      slotStartTime,
      slotEndTime,
      matchedSlot: slot
        ? {
            id: (slot as any)._id?.toString?.(),
            startTime: slot.startTime,
            endTime: slot.endTime,
          }
        : null,
    });

    if (!slot) {
      await session.abortTransaction();
      res.status(404).json({ success: false, message: "Slot not found." });
      return;
    }

    const { start, end } = getDateRange(parsedDate);
    const existingDoctorAppointment = await Appointment.findOne({
      doctor: doctorId,
      appointmentDate: { $gte: start, $lt: end },
      "slot.startTime": slot.startTime,
      "slot.endTime": slot.endTime,
      status: { $ne: "cancelled" },
    }).session(session);

    if (existingDoctorAppointment) {
      await session.abortTransaction();
      res.status(409).json({
        success: false,
        message: "This slot is already booked. Please choose another.",
      });
      return;
    }

    // ── 7. Check patient doesn't already have appointment same date+slot ──
    const existingAppointment = await Appointment.findOne({
      patient: patientId,
      appointmentDate: { $gte: start, $lt: end },
      "slot.startTime": slot.startTime,
      "slot.endTime": slot.endTime,
      status: { $nin: ["cancelled"] },
    }).session(session);

    if (existingAppointment) {
      await session.abortTransaction();
      res.status(409).json({
        success: false,
        message: "You already have an appointment at this time.",
      });
      return;
    }

    // ── 8. Create appointment. Weekly profile slots remain reusable for future dates.
    const appointment = await Appointment.create(
      [
        {
          patient: patientId,
          doctor: doctorId,
          doctorProfile: doctorProfile._id,
          appointmentDate: parsedDate,
          day: dayName,
          slot: {
            slotId: (slot as any)._id || new mongoose.Types.ObjectId(),
            startTime: slot.startTime,
            endTime: slot.endTime,
          },
          status: "pending",
          consultationFee: doctorProfile.consultationFee,
          patientNote: patientNote || "",
        },
      ],
      { session }
    );

    await session.commitTransaction();

    // Notify doctor of new booking
    sendNotification(io, doctorId.toString(), {
      type: "new_appointment",
      title: "New Appointment Request",
      message: `A patient has requested an appointment on ${parsedDate
        .toLocaleDateString("en-IN", { day: "numeric", month: "short" })} at ${slot.startTime}.`,
      data: { appointmentId: appointment[0]._id },
    });

    // Populate for response
    const populated = await Appointment.findById(appointment[0]._id)
      .populate("patient", "name email phone avatar")
      .populate("doctor", "name email phone avatar")
      .populate("doctorProfile", "specialization consultationFee");

    res.status(201).json({
      success: true,
      message: "Appointment booked successfully. Waiting for doctor confirmation.",
      appointment: populated,
    });
  } catch (error: any) {
    await session.abortTransaction();
    res.status(500).json({ success: false, message: error.message });
  } finally {
    session.endSession();
  }
};

// ═══════════════════════════════════════════════════════════════════════════
//  DOCTOR — Confirm an appointment
//  PATCH /api/appointments/:id/confirm
// ═══════════════════════════════════════════════════════════════════════════
export const confirmAppointment = async (
  req: AuthRequest,
  res: Response
): Promise<void> => {
  try {
    const { id } = req.params;
    const doctorId = req.user?._id;

    const appointment = await Appointment.findById(id);
    if (!appointment) {
      res.status(404).json({ success: false, message: "Appointment not found." });
      return;
    }

    // Only the assigned doctor can confirm
    if (appointment.doctor.toString() !== doctorId?.toString()) {
      res.status(403).json({
        success: false,
        message: "You are not authorized to confirm this appointment.",
      });
      return;
    }

    if (appointment.status !== "pending") {
      res.status(400).json({
        success: false,
        message: `Cannot confirm an appointment with status: ${appointment.status}`,
      });
      return;
    }

    appointment.status = "confirmed";
    await appointment.save();

    // Notify patient
    sendNotification(io, appointment.patient.toString(), {
      type: "appointment_confirmed",
      title: "Appointment Confirmed",
      message: `Your appointment on ${new Date(appointment.appointmentDate)
        .toLocaleDateString("en-IN", { day: "numeric", month: "short" })} at ${appointment.slot.startTime} has been confirmed.`,
      data: { appointmentId: appointment._id },
    });

    const populated = await Appointment.findById(id)
      .populate("patient", "name email phone avatar")
      .populate("doctor", "name email phone avatar")
      .populate("doctorProfile", "specialization consultationFee");

    res.status(200).json({
      success: true,
      message: "Appointment confirmed.",
      appointment: populated,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
//  DOCTOR — Mark appointment as completed
//  PATCH /api/appointments/:id/complete
// ═══════════════════════════════════════════════════════════════════════════
export const completeAppointment = async (
  req: AuthRequest,
  res: Response
): Promise<void> => {
  try {
    const { id } = req.params;
    const { doctorNote } = req.body;
    const doctorId = req.user?._id;

    const appointment = await Appointment.findById(id);
    if (!appointment) {
      res.status(404).json({ success: false, message: "Appointment not found." });
      return;
    }

    if (appointment.doctor.toString() !== doctorId?.toString()) {
      res.status(403).json({
        success: false,
        message: "Not authorized.",
      });
      return;
    }

    if (appointment.status !== "confirmed") {
      res.status(400).json({
        success: false,
        message: "Only confirmed appointments can be marked as completed.",
      });
      return;
    }

    appointment.status = "completed";
    appointment.doctorNote = doctorNote || "";
    await appointment.save();

    const populated = await Appointment.findById(id)
      .populate("patient", "name email phone avatar")
      .populate("doctor", "name email phone avatar")
      .populate("doctorProfile", "specialization consultationFee");

    res.status(200).json({
      success: true,
      message: "Appointment marked as completed.",
      appointment: populated,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
//  PATIENT or DOCTOR or ADMIN — Cancel an appointment
//  PATCH /api/appointments/:id/cancel
// ═══════════════════════════════════════════════════════════════════════════
export const cancelAppointment = async (
  req: AuthRequest,
  res: Response
): Promise<void> => {
  const session = await mongoose.startSession();
  session.startTransaction();

  try {
    const { id } = req.params;
    const { cancelReason } = req.body;
    const currentUser = req.user!;

    const appointment = await Appointment.findById(id).session(session);
    if (!appointment) {
      await session.abortTransaction();
      res.status(404).json({ success: false, message: "Appointment not found." });
      return;
    }

    // ── Authorization: only involved patient, doctor, or admin can cancel ─
    const isPatient = appointment.patient.toString() === currentUser._id.toString();
    const isDoctor = appointment.doctor.toString() === currentUser._id.toString();
    const isAdmin = currentUser.role === "admin";

    if (!isPatient && !isDoctor && !isAdmin) {
      await session.abortTransaction();
      res.status(403).json({ success: false, message: "Not authorized to cancel." });
      return;
    }

    // Cannot cancel already completed or cancelled appointments
    if (["completed", "cancelled"].includes(appointment.status)) {
      await session.abortTransaction();
      res.status(400).json({
        success: false,
        message: `Cannot cancel an appointment with status: ${appointment.status}`,
      });
      return;
    }

    // ── Free up the slot in DoctorProfile ────────────────────────────────
    const doctorProfile = await DoctorProfile.findById(
      appointment.doctorProfile
    ).session(session);

    if (doctorProfile) {
      const daySchedule = doctorProfile.availableDays.find(
        (d) => d.day === appointment.day
      );
      if (daySchedule) {
        const slot = daySchedule.slots.find((s: any) => {
          return s._id?.toString() === appointment.slot.slotId.toString();
        });
        if (slot) slot.isBooked = false;
      }
      await doctorProfile.save({ session });
    }

    // ── Update appointment ────────────────────────────────────────────────
    appointment.status = "cancelled";
    appointment.cancelledBy = currentUser.role as "patient" | "doctor" | "admin";
    appointment.cancelReason = cancelReason || "";
    await appointment.save({ session });

    await session.commitTransaction();

    // Notify the other party
    const notifyUserId = isPatient
      ? appointment.doctor.toString()
      : appointment.patient.toString();

    sendNotification(io, notifyUserId, {
      type: "appointment_cancelled",
      title: "Appointment Cancelled",
      message: `An appointment on ${new Date(appointment.appointmentDate)
        .toLocaleDateString("en-IN", { day: "numeric", month: "short" })} was cancelled.`,
      data: { appointmentId: appointment._id },
    });

    const populated = await Appointment.findById(id)
      .populate("patient", "name email phone avatar")
      .populate("doctor", "name email phone avatar")
      .populate("doctorProfile", "specialization consultationFee");

    res.status(200).json({
      success: true,
      message: "Appointment cancelled and slot is now available again.",
      appointment: populated,
    });
  } catch (error: any) {
    await session.abortTransaction();
    res.status(500).json({ success: false, message: error.message });
  } finally {
    session.endSession();
  }
};

// ═══════════════════════════════════════════════════════════════════════════
//  PATIENT — Get my appointments
//  GET /api/appointments/my?status=pending&page=1&limit=10
// ═══════════════════════════════════════════════════════════════════════════
export const getMyAppointmentsPatient = async (
  req: AuthRequest,
  res: Response
): Promise<void> => {
  try {
    const patientId = req.user?._id;
    const { status, page = "1", limit = "10" } = req.query as {
      status?: string;
      page?: string;
      limit?: string;
    };

    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.min(50, Math.max(1, parseInt(limit)));
    const skip = (pageNum - 1) * limitNum;

    const filter: any = { patient: patientId };
    if (status) filter.status = status;

    const [appointments, total] = await Promise.all([
      Appointment.find(filter)
        .populate("doctor", "name email phone avatar")
        .populate("doctorProfile", "specialization consultationFee")
        .populate("prescription")
        .sort({ appointmentDate: -1 })
        .skip(skip)
        .limit(limitNum),
      Appointment.countDocuments(filter),
    ]);

    res.status(200).json({
      success: true,
      total,
      page: pageNum,
      totalPages: Math.ceil(total / limitNum),
      appointments,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
//  DOCTOR — Get my appointments
//  GET /api/appointments/doctor/my?status=pending&page=1&limit=10
// ═══════════════════════════════════════════════════════════════════════════
export const getMyAppointmentsDoctor = async (
  req: AuthRequest,
  res: Response
): Promise<void> => {
  try {
    const doctorId = req.user?._id;
    const { status, page = "1", limit = "10" } = req.query as {
      status?: string;
      page?: string;
      limit?: string;
    };

    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.min(50, Math.max(1, parseInt(limit)));
    const skip = (pageNum - 1) * limitNum;

    const filter: any = { doctor: doctorId };
    if (status) filter.status = status;

    const [appointments, total] = await Promise.all([
      Appointment.find(filter)
        .populate("patient", "name email phone avatar")
        .populate("doctorProfile", "specialization consultationFee")
        .populate("prescription")
        .sort({ appointmentDate: -1 })
        .skip(skip)
        .limit(limitNum),
      Appointment.countDocuments(filter),
    ]);

    res.status(200).json({
      success: true,
      total,
      page: pageNum,
      totalPages: Math.ceil(total / limitNum),
      appointments,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
//  PATIENT or DOCTOR — Get single appointment detail
//  GET /api/appointments/:id
// ═══════════════════════════════════════════════════════════════════════════
export const getAppointmentById = async (
  req: AuthRequest,
  res: Response
): Promise<void> => {
  try {
    const id = req.params.id as string;
    const currentUser = req.user!;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ success: false, message: "Invalid appointment ID." });
      return;
    }

    const appointment = await Appointment.findById(id)
      .populate("patient", "name email phone avatar")
      .populate("doctor", "name email phone avatar")
      .populate("doctorProfile", "specialization consultationFee bio")
      .populate("prescription");

    if (!appointment) {
      res.status(404).json({ success: false, message: "Appointment not found." });
      return;
    }

    // Only involved patient, doctor, or admin can view
    const isPatient = appointment.patient._id.toString() === currentUser._id.toString();
    const isDoctor = appointment.doctor._id.toString() === currentUser._id.toString();
    const isAdmin = currentUser.role === "admin";

    if (!isPatient && !isDoctor && !isAdmin) {
      res.status(403).json({ success: false, message: "Not authorized." });
      return;
    }

    res.status(200).json({ success: true, appointment });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
//  ADMIN — Get all appointments
//  GET /api/appointments/admin/all?status=&page=1&limit=10
// ═══════════════════════════════════════════════════════════════════════════
export const getAllAppointmentsAdmin = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const { status, page = "1", limit = "10" } = req.query as {
      status?: string;
      page?: string;
      limit?: string;
    };

    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.min(50, Math.max(1, parseInt(limit)));
    const skip = (pageNum - 1) * limitNum;

    const filter: any = {};
    if (status) filter.status = status;

    const [appointments, total] = await Promise.all([
      Appointment.find(filter)
        .populate("patient", "name email phone")
        .populate("doctor", "name email phone")
        .populate("doctorProfile", "specialization consultationFee")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum),
      Appointment.countDocuments(filter),
    ]);

    // ── Stats summary for admin dashboard ────────────────────────────────
    const [pending, confirmed, completed, cancelled] = await Promise.all([
      Appointment.countDocuments({ status: "pending" }),
      Appointment.countDocuments({ status: "confirmed" }),
      Appointment.countDocuments({ status: "completed" }),
      Appointment.countDocuments({ status: "cancelled" }),
    ]);

    res.status(200).json({
      success: true,
      total,
      page: pageNum,
      totalPages: Math.ceil(total / limitNum),
      stats: { pending, confirmed, completed, cancelled },
      appointments,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
//  PATIENT or DOCTOR — Get videoRoomId to join call
//  GET /api/appointments/:id/room
// ═══════════════════════════════════════════════════════════════════════════
export const getVideoRoom = async (
  req: AuthRequest,
  res: Response
): Promise<void> => {
  try {
    const id = req.params.id as string;
    const currentUser = req.user!;

    const appointment = await Appointment.findById(id);
    if (!appointment) {
      res.status(404).json({ success: false, message: "Appointment not found." });
      return;
    }

    const isPatient = appointment.patient.toString() === currentUser._id.toString();
    const isDoctor = appointment.doctor.toString() === currentUser._id.toString();

    if (!isPatient && !isDoctor) {
      res.status(403).json({ success: false, message: "Not authorized." });
      return;
    }

    if (appointment.status !== "confirmed") {
      res.status(400).json({
        success: false,
        message: "Video call is only available for confirmed appointments.",
      });
      return;
    }

    res.status(200).json({
      success: true,
      videoRoomId: appointment.videoRoomId,
      appointmentId: appointment.id,
      role: currentUser.role,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};
