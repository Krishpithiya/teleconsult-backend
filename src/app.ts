// import express, { Application, Request, Response } from "express";
// import dotenv from "dotenv";
// import cors from "cors";
// import cookieParser from "cookie-parser";
// import http from "http";
// import { Server } from "socket.io";
// import connectDB from "./config/db";

// // ─── Routes
// import authRoutes from "./routes/authRoutes";
// import doctorRoutes from "./routes/doctorRoutes";
// import appointmentRoutes from "./routes/appointmentRoutes";
// import prescriptionRoutes from "./routes/prescriptionRoutes";
// import adminRoutes from "./routes/adminRoutes";
// import { registerVideoSignaling } from "./socket/videoSignaling";
// import { registerNotificationService } from "./socket/notificationService";

// dotenv.config();

// // ─── Validate required environment variables
// const REQUIRED_ENV = ["MONGO_URL", "JWT_SECRET", "CLIENT_URL"] as const;
// const missingEnv = REQUIRED_ENV.filter((key) => !process.env[key]);
// if (missingEnv.length > 0) {
//   console.error(`❌ Missing required environment variables: ${missingEnv.join(", ")}`);
//   console.error("Please create a .env file from .env.example");
//   process.exit(1);
// }

// connectDB();

// const app: Application = express();
// const httpServer = http.createServer(app);

// // ─── Socket.io setup
// export const io = new Server(httpServer, {
//   // cors: {
//   //   origin: process.env.CLIENT_URL,
//   //   methods: ["GET", "POST"],
//   //   credentials: true,
//   // },
//   cors: {
//   origin: [
//     "http://localhost:3000",
//     "http://YOUR_LAPTOP_IP:3000",
//   ],
//   methods: ["GET", "POST"],
//   credentials: true,
// },
// });

// registerVideoSignaling(io);
// registerNotificationService(io);

// // ─── Middleware
// app.use(cors({ origin: process.env.CLIENT_URL, credentials: true }));
// app.use(express.json());
// app.use(express.urlencoded({ extended: true }));
// app.use(cookieParser());

// // ─── Health check
// app.get("/api/health", (_req: Request, res: Response) => {
//   res.status(200).json({ success: true, message: "✅ TeleConsult server is running" });
// });

// // ─── Routes
// app.use("/api/auth", authRoutes);
// app.use("/api/doctors", doctorRoutes);
// app.use("/api/appointments", appointmentRoutes);
// app.use("/api/prescriptions", prescriptionRoutes);
// app.use("/api/admin", adminRoutes);

// // ─── Start server
// const PORT = process.env.PORT || 5000;
// httpServer.listen(PORT, () => {
//   console.log(`🚀 Server running on http://localhost:${PORT}`);
// });

import express, { Application, Request, Response } from "express";
import dotenv from "dotenv";
import cors from "cors";
import cookieParser from "cookie-parser";
import http from "http";
import { Server } from "socket.io";
import connectDB from "./config/db";

// ─── Routes
import authRoutes from "./routes/authRoutes";
import doctorRoutes from "./routes/doctorRoutes";
import appointmentRoutes from "./routes/appointmentRoutes";
import prescriptionRoutes from "./routes/prescriptionRoutes";
import adminRoutes from "./routes/adminRoutes";
import { registerVideoSignaling } from "./socket/videoSignaling";
import { registerNotificationService } from "./socket/notificationService";

dotenv.config();

// ─── Validate required environment variables
const REQUIRED_ENV = ["MONGO_URL", "JWT_SECRET", "CLIENT_URL"] as const;
const missingEnv = REQUIRED_ENV.filter((key) => !process.env[key]);

if (missingEnv.length > 0) {
  console.error(`❌ Missing required environment variables: ${missingEnv.join(", ")}`);
  console.error("Please create a .env file from .env.example");
  process.exit(1);
}

connectDB();

const app: Application = express();
const httpServer = http.createServer(app);

// ─── Allowed frontend origins
const allowedOrigins = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  process.env.CLIENT_URL,
].filter(Boolean) as string[];

// ─── Socket.io setup
export const io = new Server(httpServer, {
  cors: {
    origin: allowedOrigins,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    credentials: true,
  },
});

registerVideoSignaling(io);
registerNotificationService(io);

// ─── Middleware
app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// ─── Health check
app.get("/api/health", (_req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    message: "✅ TeleConsult server is running",
  });
});

// ─── Routes
app.use("/api/auth", authRoutes);
app.use("/api/doctors", doctorRoutes);
app.use("/api/appointments", appointmentRoutes);
app.use("/api/prescriptions", prescriptionRoutes);
app.use("/api/admin", adminRoutes);

app.get("/health", (req, res) => {
  res.status(200).json({
    success: true,
    message: "Server is running"
  });
});

// ─── Start server
const PORT = Number(process.env.PORT) || 5000;

httpServer.listen(PORT, "0.0.0.0", () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
  console.log(`🌐 Allowed origins: ${allowedOrigins.join(", ")}`);
});
