import { Server } from "socket.io";

// ─── Track userId → socketId map ──────────────────────────────────────────
const userSocketMap = new Map<string, string>();

export const registerNotificationService = (io: Server): void => {

  io.on("connection", (socket) => {

    // Client registers their userId on connect
    socket.on("register-user", (userId: string) => {
      userSocketMap.set(userId, socket.id);
      console.log(`📡 User registered for notifications: ${userId}`);
    });

    socket.on("disconnect", () => {
      // Remove user from map on disconnect
      userSocketMap.forEach((sid, uid) => {
        if (sid === socket.id) userSocketMap.delete(uid);
      });
    });
  });
};

// ─── Send notification to a specific user ─────────────────────────────────
export const sendNotification = (
  io: Server,
  userId: string,
  notification: {
    type:    "appointment_confirmed" | "appointment_cancelled" |
             "appointment_completed" | "doctor_verified" |
             "new_appointment" | "prescription_ready";
    title:   string;
    message: string;
    data?:   Record<string, unknown>;
  }
): void => {
  const socketId = userSocketMap.get(userId.toString());
  if (socketId) {
    io.to(socketId).emit("notification", {
      ...notification,
      timestamp: new Date().toISOString(),
      id: `notif_${Date.now()}`,
    });
    console.log(`Notification sent to ${userId}: ${notification.title}`);
  }
};