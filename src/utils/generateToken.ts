import jwt from "jsonwebtoken";
import { Response } from "express";
import mongoose from "mongoose";

// ─── Generate JWT and set as HttpOnly cookie ───────────────────────────────
export const generateTokenAndSetCookie = (
  res: Response,
  userId: mongoose.Types.ObjectId,
  role: string
): string => {

  const secret: string = process.env.JWT_SECRET || "mysecret";

  const token = jwt.sign(
    { id: userId.toString(), role },
    secret,
    {
      expiresIn: "7d",
    }
  );

  // Set token in HttpOnly cookie
  res.cookie("token", token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  });

  return token;
};

// ─── Clear the cookie on logout ────────────────────────────────────────────
export const clearCookie = (res: Response): void => {
  res.cookie("token", "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: process.env.NODE_ENV === "production" ? "none" : "lax",
    expires: new Date(0),
  });
};