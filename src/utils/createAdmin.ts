import dotenv from "dotenv";
import mongoose from "mongoose";
import User from "../models/User";

dotenv.config();

const createAdmin = async () => {
  if (!process.env.MONGO_URL) {
    console.error("❌ MONGO_URL not set in .env file");
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGO_URL as string);
  console.log("✅ Connected to MongoDB");

  const existing = await User.findOne({ role: "admin" });
  if (existing) {
    console.log("⚠️  Admin already exists:", existing.email);
    process.exit(0);
  }

  const admin = await User.create({
    name: "Super Admin",
    email: "admin@teleconsult.com",
    password: "Admin@123",
    role: "admin",
    isVerified: true,
    isActive: true,
  });

  console.log("✅ Admin created successfully!");
  console.log("   Email:    admin@teleconsult.com");
  console.log("   Password: Admin@123");
  console.log("   ⚠️  Please change the password after first login!");
  process.exit(0);
};

createAdmin().catch((err) => {
  console.error("❌ Error creating admin:", err);
  process.exit(1);
});
