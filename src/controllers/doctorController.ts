import { Request, Response } from "express";
import DoctorProfile, { IDoctorProfile } from "../models/DoctorProfile";
import Appointment from "../models/Appointment";
import User from "../models/User";
import { AuthRequest } from "../middleware/authMiddleware";
import { DoctorSearchQuery } from "../types/index";
import mongoose from "mongoose";

const VALID_DAYS = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];

const getDayName = (date: Date): string => {
  return VALID_DAYS[date.getDay() === 0 ? 6 : date.getDay() - 1];
};

const getQueryString = (value: unknown): string | undefined => {
  if (Array.isArray(value)) return typeof value[0] === "string" ? value[0] : undefined;
  return typeof value === "string" ? value : undefined;
};

const normalizeDayName = (value?: string): string | undefined => {
  if (!value) return undefined;
  const lower = value.trim().toLowerCase();
  return VALID_DAYS.find((day) => day.toLowerCase() === lower);
};

const isTruthyFlag = (value: unknown): boolean => {
  return value === true || value === "true" || value === 1 || value === "1";
};

const isInactiveFlag = (value: unknown): boolean => {
  return value === false || value === "false" || value === 0 || value === "0";
};

const isPublicDoctorProfileComplete = (profile: any): boolean => {
  return (
    !!profile?.specialization &&
    Number(profile?.experience) >= 0 &&
    Number(profile?.consultationFee) > 0
  );
};

const buildPublicDoctorProfile = (user: any, profile: any = null) => ({
  _id: profile?._id || `default-${user._id.toString()}`,
  user: {
    _id: user._id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    avatar: user.avatar,
    role: user.role,
    isVerified: isTruthyFlag(user.isVerified),
    isActive: !isInactiveFlag(user.isActive),
  },
  specialization: profile?.specialization || "General Physician",
  qualifications: profile?.qualifications || [],
  experience: Number(profile?.experience) || 0,
  consultationFee: Number(profile?.consultationFee) || 0,
  bio: profile?.bio || "",
  languages: profile?.languages?.length ? profile.languages : ["English"],
  availableDays: profile?.availableDays || [],
  averageRating: Number(profile?.averageRating) || 0,
  totalReviews: Number(profile?.totalReviews) || 0,
  isProfileComplete: !!profile?.isProfileComplete,
  profileExists: !!profile,
});

const parseDateOnly = (value?: string): Date | null => {
  if (!value) return null;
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

const getDateRange = (date: Date) => {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(start.getDate() + 1);
  return { start, end };
};

const normalizeAvailableDays = (availableDays: any[] = []) => {
  return availableDays
    .filter((dayEntry) => VALID_DAYS.includes(dayEntry?.day))
    .map((dayEntry) => ({
      day: dayEntry.day,
      slots: Array.isArray(dayEntry.slots)
        ? dayEntry.slots
            .filter((slot: any) => slot?.startTime && slot?.endTime)
            .map((slot: any) => ({
              startTime: slot.startTime,
              endTime: slot.endTime,
              isBooked: false,
            }))
        : [],
    }))
    .filter((dayEntry) => dayEntry.slots.length > 0);
};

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
      specialization,
      qualifications: Array.isArray(qualifications) ? qualifications : [],
      experience,
      consultationFee,
      bio: bio || "",
      languages: Array.isArray(languages) && languages.length ? languages : ["English"],
      availableDays: normalizeAvailableDays(availableDays || []),
    };

    let profile = await DoctorProfile.findOne({ user: userId });
    if (!profile) {
      profile = new DoctorProfile({ user: userId, ...profileData });
    } else {
      profile.set(profileData);
    }

    await profile.save();
    await profile.populate("user", "name email phone avatar isVerified");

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

    const doctorUser = await User.findOne({
      _id: userId,
      role: "doctor",
    }).select("name email phone avatar role isVerified isActive");

    if (!doctorUser || doctorUser.isActive === false) {
      res.status(404).json({ success: false, message: "Doctor not found." });
      return;
    }

    const profile = await DoctorProfile.findOne({ user: userId });
    console.log("[doctors:detail]", {
      doctorId: doctorUser?._id?.toString?.(),
      name: doctorUser?.name,
      role: doctorUser?.role,
      isVerified: doctorUser?.isVerified,
      isActive: doctorUser?.isActive,
      profileExists: !!profile,
      storedIsProfileComplete: profile?.isProfileComplete,
      computedIsProfileComplete: isPublicDoctorProfileComplete(profile),
      availableDays: profile?.availableDays?.map((d: any) => ({
        day: d.day,
        slots: d.slots?.length || 0,
      })),
    });

    res.status(200).json({
      success: true,
      profile: buildPublicDoctorProfile(doctorUser, profile),
    });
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

    {
      const userFilter: any = {
        role: "doctor",
      };

      if (name) {
        userFilter.name = { $regex: name, $options: "i" };
      }

      const doctorUsers = await User.find(userFilter)
        .select("name email avatar phone role isVerified isActive")
        .sort({ createdAt: -1 });

      const doctorUserIds = doctorUsers.map((user) => user._id);
      const profiles = await DoctorProfile.find({ user: { $in: doctorUserIds } });
      const profileByUserId = new Map(
        profiles.map((profile) => [profile.user.toString(), profile])
      );

      const visibleProfiles = doctorUsers
        .map((doctorUser) => {
          const profile = profileByUserId.get(doctorUser._id.toString()) || null;
          const profileSpecialization = profile?.specialization || "";
          const profileFee = Number(profile?.consultationFee) || 0;

          let included = true;
          const reasons: string[] = [];

          if (doctorUser.role !== "doctor") {
            included = false;
            reasons.push("user role is not doctor");
          }
          if (!isTruthyFlag(doctorUser.isVerified)) {
            included = false;
            reasons.push("doctor user is not admin verified");
          }
          if (isInactiveFlag(doctorUser.isActive)) {
            included = false;
            reasons.push("doctor user is inactive");
          }
          if (
            specialization &&
            !profileSpecialization.toLowerCase().includes(String(specialization).toLowerCase())
          ) {
            included = false;
            reasons.push("profile specialization does not match filter");
          }
          if (minFee && profileFee < parseFloat(minFee)) {
            included = false;
            reasons.push("profile consultationFee is below minFee filter");
          }
          if (maxFee && profileFee > parseFloat(maxFee)) {
            included = false;
            reasons.push("profile consultationFee is above maxFee filter");
          }

          if (included) reasons.push("included: doctor user visible to patients");

          console.log("[doctors:list]", {
            userName: doctorUser.name,
            userRole: doctorUser.role,
            userIsVerified: doctorUser.isVerified,
            normalizedUserIsVerified: isTruthyFlag(doctorUser.isVerified),
            userIsActive: doctorUser.isActive,
            normalizedUserIsActive: !isInactiveFlag(doctorUser.isActive),
            profileExists: !!profile,
            profileIsProfileComplete: profile?.isProfileComplete ?? null,
            profileIsActive: (profile as any)?.isActive ?? null,
            reason: reasons.join("; "),
          });

          return included ? buildPublicDoctorProfile(doctorUser, profile) : null;
        })
        .filter(Boolean);

      const total = visibleProfiles.length;
      const pagedProfiles = visibleProfiles.slice(skip, skip + limitNum);

      res.status(200).json({
        success: true,
        total,
        page: pageNum,
        totalPages: Math.ceil(total / limitNum),
        count: pagedProfiles.length,
        profiles: pagedProfiles,
      });
      return;
    }

    // ── Build the profile filter ──────────────────────────────────────────
    const profileFilter: any = {};

    if (specialization) {
      profileFilter.specialization = {
        $regex: specialization,
        $options: "i",  // case-insensitive
      };
    }

    if (minFee || maxFee) {
      profileFilter.consultationFee = {};
      if (minFee) profileFilter.consultationFee.$gte = parseFloat(String(minFee));
      if (maxFee) profileFilter.consultationFee.$lte = parseFloat(String(maxFee));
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
    const profiles = await DoctorProfile.find(profileFilter)
      .populate("user", "name email avatar isVerified isActive phone")
      .sort({ averageRating: -1, experience: -1 });

    const visibleProfiles = profiles.filter((profile) => {
      const doctorUser = profile.user as any;
      const visible =
        !!doctorUser?.isVerified &&
        doctorUser?.isActive !== false &&
        isPublicDoctorProfileComplete(profile);

      console.log("[doctors:list]", {
        doctorId: doctorUser?._id?.toString?.(),
        name: doctorUser?.name,
        isVerified: doctorUser?.isVerified,
        isActive: doctorUser?.isActive,
        storedIsProfileComplete: profile.isProfileComplete,
        computedIsProfileComplete: isPublicDoctorProfileComplete(profile),
        availableDays: profile.availableDays?.map((d: any) => ({
          day: d.day,
          slots: d.slots?.length || 0,
        })),
        visible,
      });

      return visible;
    });

    const total = visibleProfiles.length;
    const pagedProfiles = visibleProfiles.slice(skip, skip + limitNum);

    res.status(200).json({
      success: true,
      total,
      page: pageNum,
      totalPages: Math.ceil(total / limitNum),
      count: pagedProfiles.length,
      profiles: pagedProfiles,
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

    if (!day || !VALID_DAYS.includes(day)) {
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
      profile.availableDays[dayIndex].slots = normalizeAvailableDays([{ day, slots }])[0]?.slots || [];
    } else {
      // Add new day
      const normalizedDay = normalizeAvailableDays([{ day, slots }])[0];
      if (normalizedDay) profile.availableDays.push(normalizedDay);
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
    const day = getQueryString(req.query.day);
    const date = getQueryString(req.query.date);

    if (!mongoose.Types.ObjectId.isValid(userId)) {
      res.status(400).json({ success: false, message: "Invalid doctor ID." });
      return;
    }

    const profile = await DoctorProfile.findOne({ user: userId });
    if (!profile) {
      res.status(404).json({ success: false, message: "Doctor profile not found." });
      return;
    }

    console.log("[doctors:slots] request", {
      userId,
      rawQuery: req.query,
      selectedDate: date,
      requestedDay: day,
      availableDays: profile.availableDays?.map((d: any) => ({
        day: d.day,
        slots: d.slots?.length || 0,
      })),
    });

    if (day || date) {
      const parsedDate = parseDateOnly(date);
      const targetDay = parsedDate ? getDayName(parsedDate) : normalizeDayName(day);

      if (!targetDay || !VALID_DAYS.includes(targetDay)) {
        console.log("[doctors:slots] invalid day/date", {
          selectedDate: date,
          parsedDate,
          calculatedDayName: targetDay,
        });
        res.status(400).json({ success: false, message: "Valid day or date is required." });
        return;
      }

      // Return slots for specific day only
      const dayData = profile.availableDays.find(
        (d) => normalizeDayName(d.day) === targetDay
      );
      console.log("[doctors:slots] match", {
        selectedDate: date,
        calculatedDayName: targetDay,
        matchedDayObject: dayData
          ? { day: dayData.day, slots: dayData.slots?.length || 0 }
          : null,
      });
      if (!dayData) {
        console.log("[doctors:slots] returned slots", { count: 0, slots: [] });
        res.status(200).json({
          success: true,
          day: targetDay,
          slots: [],
          message: "No slots available for this day.",
        });
        return;
      }

      let bookedSlotKeys = new Set<string>();
      if (parsedDate) {
        const { start, end } = getDateRange(parsedDate);
        const appointments = await Appointment.find({
          doctor: userId,
          appointmentDate: { $gte: start, $lt: end },
          status: { $ne: "cancelled" },
        }).select("slot");

        bookedSlotKeys = new Set(
          appointments.map((appointment) =>
            `${appointment.slot.startTime}-${appointment.slot.endTime}`
          )
        );
      }

      const availableSlots = dayData.slots.filter(
        (slot) => !bookedSlotKeys.has(`${slot.startTime}-${slot.endTime}`)
      );
      console.log("[doctors:slots] returned slots", {
        selectedDate: date,
        calculatedDayName: targetDay,
        bookedSlotKeys: Array.from(bookedSlotKeys),
        count: availableSlots.length,
        slots: availableSlots.map((slot: any) => ({
          id: slot._id?.toString?.(),
          startTime: slot.startTime,
          endTime: slot.endTime,
        })),
      });
      res.status(200).json({ success: true, day: targetDay, date, slots: availableSlots });
      return;
    }

    // Return all reusable weekly slots. Date-specific booking is handled by ?date=YYYY-MM-DD.
    const allSlots = profile.availableDays.map((d) => ({
      day: d.day,
      slots: d.slots,
    }));

    console.log("[doctors:slots] returned all days because no date/day was provided", {
      returnedDays: allSlots.map((d) => ({ day: d.day, slots: d.slots.length })),
    });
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

    if (isVerified) {
      const profile = await DoctorProfile.findOne({ user: userId });
      if (profile) await profile.save();
    }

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
