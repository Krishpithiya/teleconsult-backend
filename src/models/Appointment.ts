import mongoose, { Document, Schema } from "mongoose";

// ─── Status flow:
// patient books → "pending"
// doctor confirms → "confirmed"
// consultation done → "completed"
// either cancels → "cancelled"

export type AppointmentStatus =
  | "pending"
  | "confirmed"
  | "completed"
  | "cancelled";

export interface IAppointment extends Document {
  _id: mongoose.Types.ObjectId;
  patient: mongoose.Types.ObjectId;        // Ref → User (patient)
  doctor: mongoose.Types.ObjectId;         // Ref → User (doctor)
  doctorProfile: mongoose.Types.ObjectId;  // Ref → DoctorProfile
  appointmentDate: Date;                   // The calendar date
  day: string;                             // "Monday" etc.
  slot: {
    slotId: mongoose.Types.ObjectId;
    startTime: string;                     // "09:00"
    endTime: string;                       // "09:30"
  };
  status: AppointmentStatus;
  consultationFee: number;                 // Snapshot of fee at booking time
  patientNote: string;                     // Patient's reason for visit
  doctorNote: string;                      // Doctor's note after consultation
  cancelledBy: "patient" | "doctor" | "admin" | null;
  cancelReason: string;
  prescription?: mongoose.Types.ObjectId; // Ref → Prescription (added later)
  videoRoomId: string;                    // Unique room ID for WebRTC call
  createdAt: Date;
  updatedAt: Date;
}

const AppointmentSchema = new Schema<IAppointment>(
  {
    patient: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    doctor: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    doctorProfile: {
      type: Schema.Types.ObjectId,
      ref: "DoctorProfile",
      required: true,
    },
    appointmentDate: {
      type: Date,
      required: [true, "Appointment date is required"],
    },
    day: {
      type: String,
      enum: ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"],
      required: true,
    },
    slot: {
      slotId: { type: Schema.Types.ObjectId, required: true },
      startTime: { type: String, required: true },
      endTime:   { type: String, required: true },
    },
    status: {
      type: String,
      enum: ["pending", "confirmed", "completed", "cancelled"],
      default: "pending",
    },
    consultationFee: {
      type: Number,
      required: true,
    },
    patientNote: {
      type: String,
      default: "",
      maxlength: [300, "Patient note cannot exceed 300 characters"],
    },
    doctorNote: {
      type: String,
      default: "",
      maxlength: [500, "Doctor note cannot exceed 500 characters"],
    },
    cancelledBy: {
      type: String,
      enum: ["patient", "doctor", "admin", null],
      default: null,
    },
    cancelReason: {
      type: String,
      default: "",
      maxlength: [300, "Cancel reason cannot exceed 300 characters"],
    },
    prescription: {
      type: Schema.Types.ObjectId,
      ref: "Prescription",
      default: null,
    },
    videoRoomId: {
      type: String,
      unique: true,
      // Auto-generated before save (see pre-save hook below)
    },
  },
  { timestamps: true }
);

// ─── Auto-generate a unique videoRoomId before save ───────────────────────
AppointmentSchema.pre("save", function () {
  if (!this.videoRoomId) {
    // Format: room_<patientId_short>_<doctorId_short>_<timestamp>
    const ts  = Date.now().toString(36);
    const pId = this.patient.toString().slice(-4);
    const dId = this.doctor.toString().slice(-4);

    this.videoRoomId = `room_${pId}_${dId}_${ts}`;
  }
});

// ─── Indexes for fast queries ─────────────────────────────────────────────
AppointmentSchema.index({ patient: 1, status: 1 });
AppointmentSchema.index({ doctor:  1, status: 1 });
AppointmentSchema.index({ appointmentDate: 1 });
AppointmentSchema.index({ videoRoomId: 1 }, { unique: true });

const Appointment = mongoose.model<IAppointment>("Appointment", AppointmentSchema);
export default Appointment;