import mongoose, { Document, Schema } from "mongoose";
import { IAvailableDay, ITimeSlot } from "../types/index";

// ─── TypeScript Interface ──────────────────────────────────────────────────
export interface IDoctorProfile extends Document {
  _id: mongoose.Types.ObjectId;
  user: mongoose.Types.ObjectId; // Ref → User
  specialization: string;
  qualifications: string[]; // ["MBBS", "MD - Cardiology"]
  experience: number; // Years of experience
  consultationFee: number; // In INR / USD
  bio: string; // Short about-me
  languages: string[]; // ["English", "Hindi"]
  availableDays: IAvailableDay[]; // Schedule with time slots
  averageRating: number;
  totalReviews: number;
  isProfileComplete: boolean;
  createdAt: Date;
  updatedAt: Date;
}

// ─── Time Slot Sub-schema ─────────────────────────────────────────────────
const TimeSlotSchema = new Schema<ITimeSlot>(
  {
    startTime: { type: String, required: true }, // "09:00"
    endTime: { type: String, required: true }, // "09:30"
    isBooked: { type: Boolean, default: false },
  },
  { _id: true }, // Keep _id so we can reference individual slots in bookings
);

// ─── Available Day Sub-schema ─────────────────────────────────────────────
const AvailableDaySchema = new Schema<IAvailableDay>(
  {
    day: {
      type: String,
      enum: [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday",
      ],
      required: true,
    },
    slots: [TimeSlotSchema],
  },
  { _id: false },
);

// ─── Doctor Profile Schema ────────────────────────────────────────────────
const DoctorProfileSchema = new Schema<IDoctorProfile>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true, // One profile per doctor user
    },
    specialization: {
      type: String,
      required: [true, "Specialization is required"],
      trim: true,
    },
    qualifications: {
      type: [String],
      default: [],
    },
    experience: {
      type: Number,
      required: [true, "Experience is required"],
      min: [0, "Experience cannot be negative"],
    },
    consultationFee: {
      type: Number,
      required: [true, "Consultation fee is required"],
      min: [0, "Fee cannot be negative"],
    },
    bio: {
      type: String,
      trim: true,
      maxlength: [500, "Bio cannot exceed 500 characters"],
      default: "",
    },
    languages: {
      type: [String],
      default: ["English"],
    },
    availableDays: {
      type: [AvailableDaySchema],
      default: [],
    },
    averageRating: {
      type: Number,
      default: 0,
      min: 0,
      max: 5,
    },
    totalReviews: {
      type: Number,
      default: 0,
    },
    isProfileComplete: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true },
);

// ─── Auto-mark profile complete when key fields are filled ────────────────
DoctorProfileSchema.pre("save", function (next: any) {
  this.isProfileComplete =
    !!this.specialization &&
    this.experience >= 0 &&
    this.consultationFee > 0 &&
    this.availableDays.length > 0;
  next();
});

// ─── Index for fast search by specialization ──────────────────────────────
DoctorProfileSchema.index({ specialization: 1 });
DoctorProfileSchema.index({ consultationFee: 1 });

const DoctorProfile = mongoose.model<IDoctorProfile>(
  "DoctorProfile",
  DoctorProfileSchema,
);
export default DoctorProfile;
