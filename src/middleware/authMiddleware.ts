import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import User, { IUser } from "../models/User";

// ─── Extend Express Request to carry user info ────────────────────────────
export interface AuthRequest extends Request {
  user?: IUser;
}

// ─── Decoded JWT payload shape ────────────────────────────────────────────
interface JwtPayload {
  id: string;
  role: string;
}

// ─── Middleware 1: Verify JWT ──────────────────────────────────────────────
export const protect = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    // Accept token from cookie OR Authorization header (Bearer token)
    let token: string | undefined =
      req.cookies?.token ||
      (req.headers.authorization?.startsWith("Bearer ")
        ? req.headers.authorization.split(" ")[1]
        : undefined);

    if (!token) {
      res.status(401).json({ success: false, message: "Not authorized. No token." });
      return;
    }

    // Verify token
    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET as string
    ) as JwtPayload;

    // Attach user to request (exclude password)
    const user = await User.findById(decoded.id);
    if (!user) {
      res.status(401).json({ success: false, message: "User no longer exists." });
      return;
    }

    if (!user.isActive) {
      res.status(403).json({ success: false, message: "Your account has been deactivated." });
      return;
    }

    req.user = user;
    next();
  } catch (error) {
    res.status(401).json({ success: false, message: "Token invalid or expired." });
  }
};

// ─── Middleware 2: Role-based access control ──────────────────────────────
// Usage: protect, restrictTo("admin")  OR  protect, restrictTo("admin","doctor")
export const restrictTo = (...roles: string[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role)) {
      res.status(403).json({
        success: false,
        message: `Access denied. Only ${roles.join(" or ")} can do this.`,
      });
      return;
    }
    next();
  };
};

// ─── Convenience role middlewares (shorthand) ─────────────────────────────
export const isAdmin   = restrictTo("admin");
export const isDoctor  = restrictTo("doctor");
export const isPatient = restrictTo("patient");
export const isDoctorOrPatient = restrictTo("doctor", "patient");