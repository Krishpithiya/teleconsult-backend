import { Request, Response } from "express";
import DoctorProfile, { IDoctorProfile } from "../models/DoctorProfile";
import User from "../models/User";
import { AuthRequest } from "../middleware/authMiddleware";
import { DoctorSearchQuery } from "../types/index";
import mongoose from "mongoose";

// ═══════════════════════════════════════════════════════════════════════════
//  DOCTOR — Create or Update their own profile
//  POST /api/doctors/profile
// ═══════════════════════════════════════════════════════════════════════════
export const upsertDoctorProfile = async (
  req: AuthRequest,
  res: Response
): Promise<void> => {
  try {
    const userId = req.user?._id;

    const {
      specialization,
      qualifications,
      experience,
      consultationFee,
      bio,
      languages,
      availableDays,
    } = req.body;

    // Validate required fields
    if (!specialization || experience === undefined || !consultationFee) {
      res.status(400).json({
        success: false,
        message: "Specialization, experience and consultationFee are required.",
      });
      return;
    }

    // Validate availableDays structure if provided
    if (availableDays && !Array.isArray(availableDays)) {
      res.status(400).json({
        success: false,
        message: "availableDays must be an array.",
      });
      return;
    }

    const profileData = {
      user: userId,
      specialization,
      qualifications: qualifications || [],
      experience,
      consultationFee,
      bio: bio || "",
      languages: languages || ["English"],
      availableDays: availableDays || [],
    };

    // upsert: create if not exists, update if exists
    const profile = await DoctorProfile.findOneAndUpdate(
      { user: userId },
      profileData,
      { new: true, upsert: true, runValidators: true }
    ).populate("user", "name email phone avatar isVerified");

    res.status(200).json({
      success: true,
      message: "Profile saved successfully.",
      profile,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
//  DOCTOR — Get own profile
//  GET /api/doctors/profile/me
// ═══════════════════════════════════════════════════════════════════════════
export const getMyDoctorProfile = async (
  req: AuthRequest,
  res: Response
): Promise<void> => {
  try {
    const profile = await DoctorProfile.findOne({ user: req.user?._id }).populate(
      "user",
      "name email phone avatar isVerified"
    );

    if (!profile) {
      res.status(404).json({
        success: false,
        message: "Profile not found. Please create your profile first.",
      });
      return;
    }

    res.status(200).json({ success: true, profile });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
//  PUBLIC — Get single doctor profile by userId
//  GET /api/doctors/:userId
// ═══════════════════════════════════════════════════════════════════════════
export const getDoctorById = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const userIdParam = req.params.userId;
    const userId = Array.isArray(userIdParam) ? userIdParam[0] : userIdParam;

    if (!userId || !mongoose.Types.ObjectId.isValid(userId)) {
      res.status(400).json({ success: false, message: "Invalid doctor ID." });
      return;
    }

    const profile = await DoctorProfile.findOne({ user: userId }).populate(
      "user",
      "name email phone avatar isVerified isActive"
    );

    if (!profile) {
      res.status(404).json({ success: false, message: "Doctor profile not found." });
      return;
    }

    res.status(200).json({ success: true, profile });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
//  PUBLIC — Search / List all verified doctors
//  GET /api/doctors?specialization=&name=&page=&limit=&minFee=&maxFee=
// ═══════════════════════════════════════════════════════════════════════════
export const searchDoctors = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const {
      specialization,
      name,
      page = "1",
      limit = "10",
      minFee,
      maxFee,
    } = req.query as DoctorSearchQuery;

    const pageNum  = Math.max(1, parseInt(page));
    const limitNum = Math.min(50, Math.max(1, parseInt(limit)));
    const skip     = (pageNum - 1) * limitNum;

    // ── Build the profile filter ──────────────────────────────────────────
    const profileFilter: any = { isProfileComplete: true };

    if (specialization) {
      profileFilter.specialization = {
        $regex: specialization,
        $options: "i",  // case-insensitive
      };
    }

    if (minFee || maxFee) {
      profileFilter.consultationFee = {};
      if (minFee) profileFilter.consultationFee.$gte = parseFloat(minFee);
      if (maxFee) profileFilter.consultationFee.$lte = parseFloat(maxFee);
    }

    // ── Build the user filter (for name search) ───────────────────────────
    // We need verified, active doctors only
    const userFilter: any = {
      role: "doctor",
      isVerified: true,
      isActive: true,
    };

    if (name) {
      userFilter.name = { $regex: name, $options: "i" };
    }

    // Find matching user IDs first
    const matchingUsers = await User.find(userFilter).select("_id");
    const matchingUserIds = matchingUsers.map((u) => u._id);

    // Add user filter to profile query
    profileFilter.user = { $in: matchingUserIds };

    // ── Execute query with pagination ─────────────────────────────────────
    const [profiles, total] = await Promise.all([
      DoctorProfile.find(profileFilter)
        .populate("user", "name email avatar isVerified phone")
        .sort({ averageRating: -1, experience: -1 })
        .skip(skip)
        .limit(limitNum),
      DoctorProfile.countDocuments(profileFilter),
    ]);

    res.status(200).json({
      success: true,
      total,
      page: pageNum,
      totalPages: Math.ceil(total / limitNum),
      count: profiles.length,
      profiles,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
//  DOCTOR — Update available time slots for a specific day
//  PUT /api/doctors/slots
// ═══════════════════════════════════════════════════════════════════════════
export const updateAvailableSlots = async (
  req: AuthRequest,
  res: Response
): Promise<void> => {
  try {
    const { day, slots } = req.body;

    const validDays = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];

    if (!day || !validDays.includes(day)) {
      res.status(400).json({ success: false, message: "Valid day is required." });
      return;
    }

    if (!slots || !Array.isArray(slots)) {
      res.status(400).json({ success: false, message: "slots must be an array." });
      return;
    }

    const profile = await DoctorProfile.findOne({ user: req.user?._id });
    if (!profile) {
      res.status(404).json({ success: false, message: "Doctor profile not found." });
      return;
    }

    // Find the day entry and replace its slots, or add new day entry
    const dayIndex = profile.availableDays.findIndex((d) => d.day === day);

    if (dayIndex > -1) {
      // Replace existing day's slots
      profile.availableDays[dayIndex].slots = slots;
    } else {
      // Add new day
      profile.availableDays.push({ day, slots });
    }

    await profile.save();

    res.status(200).json({
      success: true,
      message: `Slots updated for ${day}.`,
      availableDays: profile.availableDays,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
//  DOCTOR — Get available slots for a specific day (for patients to view)
//  GET /api/doctors/:userId/slots?day=Monday
// ═══════════════════════════════════════════════════════════════════════════
export const getDoctorSlots = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const rawUserId = req.params.userId;
    const userId = Array.isArray(rawUserId) ? rawUserId[0] : rawUserId;
    const { day } = req.query as { day: string };

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      res.status(400).json({ success: false, message: "Invalid doctor ID." });
      return;
    }

    const profile = await DoctorProfile.findOne({ user: userId });
    if (!profile) {
      res.status(404).json({ success: false, message: "Doctor profile not found." });
      return;
    }

    if (day) {
      // Return slots for specific day only
      const dayData = profile.availableDays.find((d) => d.day === day);
      if (!dayData) {
        res.status(200).json({
          success: true,
          day,
          slots: [],
          message: "No slots available for this day.",
        });
        return;
      }

      // Return only unbooked slots
      const availableSlots = dayData.slots.filter((s) => !s.isBooked);
      res.status(200).json({ success: true, day, slots: availableSlots });
      return;
    }

    // Return all days with unbooked slots
    const allSlots = profile.availableDays.map((d) => ({
      day: d.day,
      slots: d.slots.filter((s) => !s.isBooked),
    }));

    res.status(200).json({ success: true, availableDays: allSlots });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
//  ADMIN — Verify or unverify a doctor
//  PATCH /api/doctors/:userId/verify
// ═══════════════════════════════════════════════════════════════════════════
export const verifyDoctor = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const { userId } = req.params;
    const { isVerified } = req.body;

    if (typeof userId !== "string" || !mongoose.Types.ObjectId.isValid(userId)) {
      res.status(400).json({ success: false, message: "Invalid user ID." });
      return;
    }

    if (typeof isVerified !== "boolean") {
      res.status(400).json({ success: false, message: "isVerified must be true or false." });
      return;
    }

    const user = await User.findById(userId);
    if (!user || user.role !== "doctor") {
      res.status(404).json({ success: false, message: "Doctor not found." });
      return;
    }

    user.isVerified = isVerified;
    await user.save();

    res.status(200).json({
      success: true,
      message: isVerified
        ? "Doctor verified successfully."
        : "Doctor verification revoked.",
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        isVerified: user.isVerified,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ═══════════════════════════════════════════════════════════════════════════
//  ADMIN — Get all doctors (verified + unverified)
//  GET /api/doctors/admin/all?isVerified=false&page=1&limit=10
// ═══════════════════════════════════════════════════════════════════════════
export const getAllDoctorsAdmin = async (
  req: Request,
  res: Response
): Promise<void> => {
  try {
    const { isVerified, page = "1", limit = "10" } = req.query as {
      isVerified?: string;
      page?: string;
      limit?: string;
    };

    const pageNum  = Math.max(1, parseInt(page));
    const limitNum = Math.min(50, Math.max(1, parseInt(limit)));
    const skip     = (pageNum - 1) * limitNum;

    // Build user filter
    const userFilter: any = { role: "doctor" };
    if (isVerified !== undefined) {
      userFilter.isVerified = isVerified === "true";
    }

    const doctorUsers = await User.find(userFilter).select("_id");
    const doctorUserIds = doctorUsers.map((u) => u._id);

    const [profiles, total] = await Promise.all([
      DoctorProfile.find({ user: { $in: doctorUserIds } })
        .populate("user", "name email phone avatar isVerified isActive createdAt")
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limitNum),
      DoctorProfile.countDocuments({ user: { $in: doctorUserIds } }),
    ]);

    // Also include doctors who registered but haven't created a profile yet
    const profiledUserIds = profiles.map((p) =>
      p.user instanceof mongoose.Types.ObjectId ? p.user : (p.user as any)._id
    );

    const unprofiledDoctors = await User.find({
      ...userFilter,
      _id: { $nin: profiledUserIds },
    }).select("name email phone avatar isVerified isActive createdAt");

    res.status(200).json({
      success: true,
      total,
      page: pageNum,
      totalPages: Math.ceil(total / limitNum),
      profiles,
      unprofiledDoctors, // doctors registered but no profile yet
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};