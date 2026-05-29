// ─── Time Slot shape used in DoctorProfile ────────────────────────────────
export interface ITimeSlot {
  startTime: string;  // e.g. "09:00"
  endTime: string;    // e.g. "09:30"
  isBooked: boolean;
}

// ─── Available Day shape ──────────────────────────────────────────────────
export interface IAvailableDay {
  day: "Monday" | "Tuesday" | "Wednesday" | "Thursday" | "Friday" | "Saturday" | "Sunday";
  slots: ITimeSlot[];
}

// ─── Query params for doctor search ──────────────────────────────────────
export interface DoctorSearchQuery {
  specialization?: string;
  name?: string;
  page?: string;
  limit?: string;
  minFee?: string;
  maxFee?: string;
}