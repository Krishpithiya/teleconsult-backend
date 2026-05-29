import { Request, Response } from "express";
import User from "../models/User";
import { generateTokenAndSetCookie, clearCookie } from "../utils/generateToken";
import { AuthRequest } from "../middleware/authMiddleware";

// ─── REGISTER ─────────────────────────────────────────────────────────────
// POST /api/auth/register
export const register = async (req: Request, res: Response): Promise<void> => {
  try {
    const { name, email, password, role, phone } = req.body;

    // Basic validation
    if (!name || !email || !password) {
      res.status(400).json({ success: false, message: "Name, email and password are required." });
      return;
    }

    // Prevent registering as admin via public API
    const requestedRole = role || "patient";
    if (requestedRole === "admin") {
      res.status(403).json({ success: false, message: "Cannot register as admin." });
      return;
    }

    // Normalise email before duplicate check
    const normalizedEmail = email.toLowerCase().trim();

    // Check if email already exists
    const existingUser = await User.findOne({ email: normalizedEmail });
    if (existingUser) {
      res.status(409).json({ success: false, message: "An account with this email already exists." });
      return;
    }

    // Patients are auto-verified; doctors need admin approval
    const isVerified = requestedRole === "doctor" ? false : true;

    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password,
      role: requestedRole,
      phone: phone?.trim() || undefined,
      isVerified,
    });

    // Generate JWT and set cookie
    const token = generateTokenAndSetCookie(res, user._id, user.role);

    res.status(201).json({
      success: true,
      message:
        user.role === "doctor"
          ? "Registered successfully. Please wait for admin verification before seeing patients."
          : "Registered successfully. Welcome to TeleConsult!",
      token,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        isVerified: user.isVerified,
        phone: user.phone,
        avatar: user.avatar,
      },
    });
  } catch (error: any) {
    // Handle Mongoose validation errors nicely
    if (error.code === 11000) {
      res.status(409).json({ success: false, message: "An account with this email already exists." });
      return;
    }
    if (error.name === "ValidationError") {
      const messages = Object.values(error.errors).map((e: any) => e.message);
      res.status(400).json({ success: false, message: messages[0] });
      return;
    }
    res.status(500).json({ success: false, message: error.message });
  }
};

// ─── LOGIN ────────────────────────────────────────────────────────────────
// POST /api/auth/login
export const login = async (req: Request, res: Response): Promise<void> => {
  try {
    const { email, password } = req.body;
    console.log("LOGIN HIT FROM MOBILE:", req.body);

    if (!email || !password) {
      res.status(400).json({ success: false, message: "Email and password are required." });
      return;
    }

    // Normalise email — schema stores lowercase
    const normalizedEmail = email.toLowerCase().trim();

    // Explicitly select password (it's hidden by default via `select: false`)
    const user = await User.findOne({ email: normalizedEmail }).select("+password");

    if (!user) {
      res.status(401).json({ success: false, message: "Invalid email or password." });
      return;
    }

    // Check if account is active
    if (!user.isActive) {
      res.status(403).json({ success: false, message: "Your account has been deactivated. Please contact support." });
      return;
    }

    // Compare password
    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      res.status(401).json({ success: false, message: "Invalid email or password." });
      return;
    }

    const token = generateTokenAndSetCookie(res, user._id, user.role);

    res.status(200).json({
      success: true,
      message: "Login successful.",
      token,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        isVerified: user.isVerified,
        phone: user.phone,
        avatar: user.avatar,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ─── LOGOUT ───────────────────────────────────────────────────────────────
// POST /api/auth/logout
export const logout = (_req: Request, res: Response): void => {
  clearCookie(res);
  res.status(200).json({ success: true, message: "Logged out successfully." });
};

// ─── GET CURRENT USER (Me) ────────────────────────────────────────────────
// GET /api/auth/me  (protected)
export const getMe = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = await User.findById(req.user?._id);
    if (!user) {
      res.status(404).json({ success: false, message: "User not found." });
      return;
    }

    res.status(200).json({
      success: true,
      user: {
        _id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        isVerified: user.isVerified,
        phone: user.phone,
        avatar: user.avatar,
        createdAt: user.createdAt,
      },
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ─── UPDATE PASSWORD ──────────────────────────────────────────────────────
// PUT /api/auth/update-password  (protected)
export const updatePassword = async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      res.status(400).json({ success: false, message: "Both current and new password are required." });
      return;
    }

    const user = await User.findById(req.user?._id).select("+password");
    if (!user) {
      res.status(404).json({ success: false, message: "User not found." });
      return;
    }

    const isMatch = await user.comparePassword(currentPassword);
    if (!isMatch) {
      res.status(401).json({ success: false, message: "Current password is incorrect." });
      return;
    }

    user.password = newPassword; // Pre-save hook will hash it
    await user.save();

    res.status(200).json({ success: true, message: "Password updated successfully." });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ─── FORGOT PASSWORD — Check email exists ────────────────────────────────
// POST /api/auth/forgot-password/check
export const checkEmailForReset = async (req: Request, res: Response): Promise<void> => {
  try {
    const { email } = req.body;
    if (!email) {
      res.status(400).json({ success: false, message: "Email is required." });
      return;
    }

    // Must normalise — schema stores lowercase
    const normalizedEmail = email.toLowerCase().trim();
    const user = await User.findOne({ email: normalizedEmail });

    if (!user) {
      res.status(404).json({ success: false, message: "No account found with this email address." });
      return;
    }

    res.status(200).json({
      success: true,
      message: "Email verified. You can now reset your password.",
      userId: user._id,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ─── RESET PASSWORD — Set new password ───────────────────────────────────
// POST /api/auth/reset-password
export const resetPassword = async (req: Request, res: Response): Promise<void> => {
  try {
    const { userId, newPassword } = req.body;

    if (!userId || !newPassword) {
      res.status(400).json({ success: false, message: "userId and newPassword are required." });
      return;
    }
    if (newPassword.length < 6) {
      res.status(400).json({ success: false, message: "Password must be at least 6 characters." });
      return;
    }

    const user = await User.findById(userId).select("+password");
    if (!user) {
      res.status(404).json({ success: false, message: "User not found." });
      return;
    }

    user.password = newPassword; // pre-save hook hashes it
    await user.save();

    res.status(200).json({ success: true, message: "Password reset successfully. You can now log in." });
  } catch (error: any) {
    res.status(500).json({ success: false, message: error.message });
  }
};
