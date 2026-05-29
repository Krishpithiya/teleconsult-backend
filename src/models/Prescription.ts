import mongoose, { Document, Schema } from "mongoose";

export interface IPrescriptionMedicine {
  name:         string;
  dosage:       string;   // "500mg"
  frequency:    string;   // "Twice a day"
  duration:     string;   // "7 days"
  instructions: string;   // "After meals"
}

export interface IPrescription extends Document {
  _id:          mongoose.Types.ObjectId;
  appointment:  mongoose.Types.ObjectId;  // Ref → Appointment
  patient:      mongoose.Types.ObjectId;  // Ref → User
  doctor:       mongoose.Types.ObjectId;  // Ref → User
  diagnosis:    string;
  medicines:    IPrescriptionMedicine[];
  advice:       string;
  followUpDate?: Date;
  createdAt:    Date;
  updatedAt:    Date;
}

const MedicineSchema = new Schema<IPrescriptionMedicine>(
  {
    name:         { type: String, required: true, trim: true },
    dosage:       { type: String, required: true },
    frequency:    { type: String, required: true },
    duration:     { type: String, required: true },
    instructions: { type: String, default: "" },
  },
  { _id: false }
);

const PrescriptionSchema = new Schema<IPrescription>(
  {
    appointment: {
      type:     Schema.Types.ObjectId,
      ref:      "Appointment",
      required: true,
      unique:   true, // One prescription per appointment
    },
    patient: {
      type:     Schema.Types.ObjectId,
      ref:      "User",
      required: true,
    },
    doctor: {
      type:     Schema.Types.ObjectId,
      ref:      "User",
      required: true,
    },
    diagnosis: {
      type:      String,
      required:  [true, "Diagnosis is required"],
      trim:      true,
      maxlength: [500, "Diagnosis too long"],
    },
    medicines: {
      type:    [MedicineSchema],
      default: [],
    },
    advice: {
      type:      String,
      default:   "",
      maxlength: [1000, "Advice too long"],
    },
    followUpDate: {
      type: Date,
    },
  },
  { timestamps: true }
);

PrescriptionSchema.index({ patient: 1 });
PrescriptionSchema.index({ doctor:  1 });
PrescriptionSchema.index({ appointment: 1 });

const Prescription = mongoose.model<IPrescription>("Prescription", PrescriptionSchema);
export default Prescription;