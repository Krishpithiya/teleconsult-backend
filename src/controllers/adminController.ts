import { Request, Response } from "express";
import mongoose from "mongoose";
import User from "../models/User";
import DoctorProfile from "../models/DoctorProfile";
import Appointment from "../models/Appointment";
import { sendNotification } from "../socket/notificationService";
import { io } from "../app";

const isCompleteDoctorProfile = (profile: any): boolean => {
  return (
    !!profile.specialization &&
    profile.experience >= 0 &&
    profile.consultationFee > 0 &&
    Array.isArray(profile.availableDays) &&
    profile.availableDays.length > 0
  );
};

// ═══════════════════════════════════════════════════════════════════════════
//  GET platform-wide stats
//  GET /api/admin/stats
// ═══════════════════════════════════════════════════════════════════════════
export const getPlatformStats = async (
  _req: Request,
  res: Response
): Promise<void> => {
  try {
    const [
      totalUsers,
      totalDoctors,
      verifiedDoctors,
      pendingDoctors,
      totalPatients,
      totalAppointments,
      pendingAppointments,
      confirmedAppointments,
      completedAppointments,
      cancelledAppointments,
    ] = await Promise.all([
      User.countDocuments({ isActive: true }),
      User.countDocuments({ role: "doctor" }),
      User.countDocuments({ role: "doctor", isVerified: true }),
      User.countDocuments({ role: "doctor", isVerified: false }),
      User.countDocuments({ role: "patient" }),
      Appointment.countDocuments({}),
      Appointment.countDocuments({ status: "pending" }),
      Appointment.countDocuments({ status: "confirmed" }),
      Appointment.countDocuments({ status: "completed" }),
      Appointment.countDocuments({ status: "cancelled" }),
    ]);

    res.status(200).json({
      success: true,
      stats: {
        users: {
          total:     totalUsers,
          doctors:   totalDoctors,
          verified:  verifiedDoctors,
          pending:   pendingDoctors,
          patients:  totalPatients,
        },
        appointments: {
          total:     totalAppointments,
          pending:   pendingAppointments,
          confirmed: confirmedAppointments,
          completed: completedAppointments,
          cancelled: cancelledAppointments,
        },
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
//  GET all users with pagination + filters
//  GET /api/admin/users?role=&isActive=&page=&limit=&search=
// ═══════════════════════════════════════════════════════════════════════════
export const getAllUsers = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const {
      role, isActive, page = "1", limit = "10", search,
    } = req.query as Record<string, string>;

    const pageNum  = Math.max(1, parseInt(page));
    const limitNum = Math.min(50, Math.max(1, parseInt(limit)));
    const skip     = (pageNum - 1) * limitNum;

    const filter: any = {};
    if (role)     filter.role     = role;
    if (isActive) filter.isActive = isActive === "true";
    if (search)   filter.$or = [
      { name:  { $regex: search, $options: "i" } },
      { email: { $regex: search, $options: "i" } },
    ];

    const [users, total] = await Promise.all([
      User.find(filter)
        .select("-password")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum),
      User.countDocuments(filter),
    ]);

    res.status(200).json({
      success: true,
      total,
      page: pageNum,
      totalPages: Math.ceil(total / limitNum),
      users,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
//  TOGGLE user active/inactive
//  PATCH /api/admin/users/:userId/toggle-active
// ═══════════════════════════════════════════════════════════════════════════
export const toggleUserActive = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userId = Array.isArray(req.params.userId)
      ? req.params.userId[0]
      : req.params.userId;

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      res.status(400).json({ success: false, message: "Invalid user ID." });
      return;
    }

    const user = await User.findById(userId);
    if (!user) {
      res.status(404).json({ success: false, message: "User not found." });
      return;
    }

    if (user.role === "admin") {
      res.status(403).json({
        success: false,
        message: "Cannot deactivate an admin account.",
      });
      return;
    }

    user.isActive = !user.isActive;
    await user.save();

    res.status(200).json({
      success: true,
      message: user.isActive
        ? "User activated successfully."
        : "User deactivated successfully.",
      user: {
        _id:      user._id,
        name:     user.name,
        email:    user.email,
        role:     user.role,
        isActive: user.isActive,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
//  VERIFY / UNVERIFY doctor + send notification
//  PATCH /api/admin/doctors/:userId/verify
// ═══════════════════════════════════════════════════════════════════════════
export const verifyDoctorAdmin = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userIdParam = Array.isArray(req.params.userId)
      ? req.params.userId[0]
      : req.params.userId;
    const { isVerified } = req.body;

    if (!userIdParam || !mongoose.Types.ObjectId.isValid(userIdParam)) {
      res.status(400).json({ success: false, message: "Invalid user ID." });
      return;
    }

    if (typeof isVerified !== "boolean") {
      res.status(400).json({
        success: false,
        message: "isVerified must be a boolean.",
      });
      return;
    }

    const user = await User.findById(userIdParam);
    if (!user || user.role !== "doctor") {
      res.status(404).json({ success: false, message: "Doctor not found." });
      return;
    }

    user.isVerified = isVerified;
    await user.save();

    if (isVerified) {
      const profile = await DoctorProfile.findOne({ user: userIdParam });
      if (profile && profile.isProfileComplete !== isCompleteDoctorProfile(profile)) {
        profile.isProfileComplete = isCompleteDoctorProfile(profile);
        await profile.save();
      }
    }

    // Notify doctor via socket
    sendNotification(io, userIdParam, {
      type:    "doctor_verified",
      title:   isVerified
        ? "Account Verified ✅"
        : "Verification Revoked",
      message: isVerified
        ? "Your doctor account has been verified. You can now accept appointments!"
        : "Your doctor account verification has been revoked by an admin.",
    });

    res.status(200).json({
      success: true,
      message: isVerified
        ? "Doctor verified successfully."
        : "Doctor verification revoked.",
      user: {
        _id:        user._id,
        name:       user.name,
        email:      user.email,
        isVerified: user.isVerified,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
//  GET all doctors with profile + filters for admin
//  GET /api/admin/doctors?isVerified=&page=&limit=&search=
// ═══════════════════════════════════════════════════════════════════════════
export const getAdminDoctors = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const {
      isVerified, page = "1", limit = "10", search,
    } = req.query as Record<string, string>;

    const pageNum  = Math.max(1, parseInt(page));
    const limitNum = Math.min(50, Math.max(1, parseInt(limit)));
    const skip     = (pageNum - 1) * limitNum;

    // Build user filter
    const userFilter: any = { role: "doctor" };
    if (isVerified !== undefined && isVerified !== "")
      userFilter.isVerified = isVerified === "true";
    if (search) userFilter.$or = [
      { name:  { $regex: search, $options: "i" } },
      { email: { $regex: search, $options: "i" } },
    ];

    const matchingUsers = await User.find(userFilter)
      .select("-password")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum);

    const total = await User.countDocuments(userFilter);

    // Fetch profiles for matched users
    const userIds  = matchingUsers.map(u => u._id);
    const profiles = await DoctorProfile.find({ user: { $in: userIds } });

    // Merge user + profile
    const doctorsWithProfile = matchingUsers.map(user => {
      const profile = profiles.find(
        p => p.user.toString() === user._id.toString()
      );
      return { user, profile: profile || null };
    });

    res.status(200).json({
      success: true,
      total,
      page: pageNum,
      totalPages: Math.ceil(total / limitNum),
      doctors: doctorsWithProfile,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
//  GET all appointments for admin
//  GET /api/admin/appointments?status=&page=&limit=
// ═══════════════════════════════════════════════════════════════════════════
export const getAdminAppointments = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const {
      status, page = "1", limit = "10",
    } = req.query as Record<string, string>;

    const pageNum  = Math.max(1, parseInt(page));
    const limitNum = Math.min(50, Math.max(1, parseInt(limit)));
    const skip     = (pageNum - 1) * limitNum;

    const filter: any = {};
    if (status) filter.status = status;

    const [appointments, total] = await Promise.all([
      Appointment.find(filter)
        .populate("patient",       "name email phone avatar")
        .populate("doctor",        "name email phone avatar")
        .populate("doctorProfile", "specialization consultationFee")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum),
      Appointment.countDocuments(filter),
    ]);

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
