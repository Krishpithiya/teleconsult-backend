// import { Server, Socket } from "socket.io";

// // ─── Track who is in which room ──────────────────────────────────────────
// interface RoomParticipant {
//   socketId: string;
//   userId: string;
//   role: string;
//   name: string;
// }

// const rooms = new Map<string, RoomParticipant[]>();

// export const registerVideoSignaling = (io: Server): void => {
//   io.on("connection", (socket: Socket) => {
//     console.log(`🔌 Socket connected: ${socket.id}`);

//     // ── JOIN ROOM ──────────────────────────────────────────────────────────
//     // Client emits: { roomId, userId, role, name }
//     socket.on("join-room", ({ roomId, userId, role, name }) => {
//       socket.join(roomId);

//       // Register participant
//       if (!rooms.has(roomId)) rooms.set(roomId, []);
//       const participants = rooms.get(roomId)!;

//       // Remove any stale entry for same userId
//       const filtered = participants.filter((p) => p.userId !== userId);
//       filtered.push({ socketId: socket.id, userId, role, name });
//       rooms.set(roomId, filtered);

//       console.log(`👤 ${name} (${role}) joined room: ${roomId}`);

//       // Tell existing participants about the new joiner
//       socket.to(roomId).emit("user-joined", {
//         socketId: socket.id,
//         userId,
//         role,
//         name,
//       });

//       // Tell the joiner who is already in the room
//       const others = filtered.filter((p) => p.socketId !== socket.id);
//       socket.emit("room-participants", others);
//     });

//     // ── WebRTC OFFER ───────────────────────────────────────────────────────
//     // Caller sends offer SDP to a specific peer
//     // socket.on("offer", ({ targetSocketId, offer, fromName }) => {
//     //   io.to(targetSocketId).emit("offer", {
//     //     offer,
//     //     fromSocketId: socket.id,
//     //     fromName,
//     //   });
//     // });

//     // // ── WebRTC ANSWER ──────────────────────────────────────────────────────
//     // socket.on("answer", ({ targetSocketId, answer }) => {
//     //   io.to(targetSocketId).emit("answer", {
//     //     answer,
//     //     fromSocketId: socket.id,
//     //   });
//     // });

//     // // ── ICE CANDIDATE ─────────────────────────────────────────────────────
//     // socket.on("ice-candidate", ({ targetSocketId, candidate }) => {
//     //   io.to(targetSocketId).emit("ice-candidate", {
//     //     candidate,
//     //     fromSocketId: socket.id,
//     //   });
//     // });

//     socket.on("offer", ({ roomId, targetSocketId, offer, fromName }) => {
//       console.log("📤 OFFER from:", socket.id, "to:", targetSocketId || roomId);

//       if (targetSocketId) {
//         io.to(targetSocketId).emit("offer", {
//           offer,
//           fromSocketId: socket.id,
//           fromName,
//         });
//       } else if (roomId) {
//         socket.to(roomId).emit("offer", {
//           offer,
//           fromSocketId: socket.id,
//           fromName,
//         });
//       }
//     });

//     socket.on("answer", ({ roomId, targetSocketId, answer }) => {
//       console.log(
//         "📥 ANSWER from:",
//         socket.id,
//         "to:",
//         targetSocketId || roomId,
//       );

//       if (targetSocketId) {
//         io.to(targetSocketId).emit("answer", {
//           answer,
//           fromSocketId: socket.id,
//         });
//       } else if (roomId) {
//         socket.to(roomId).emit("answer", {
//           answer,
//           fromSocketId: socket.id,
//         });
//       }
//     });

//     socket.on("ice-candidate", ({ roomId, targetSocketId, candidate }) => {
//       console.log("🧊 ICE from:", socket.id, "to:", targetSocketId || roomId);

//       if (targetSocketId) {
//         io.to(targetSocketId).emit("ice-candidate", {
//           candidate,
//           fromSocketId: socket.id,
//         });
//       } else if (roomId) {
//         socket.to(roomId).emit("ice-candidate", {
//           candidate,
//           fromSocketId: socket.id,
//         });
//       }
//     });

//     // ── MEDIA TOGGLE (mic/camera) ─────────────────────────────────────────
//     socket.on("media-toggle", ({ roomId, type, enabled }) => {
//       socket.to(roomId).emit("peer-media-toggle", {
//         socketId: socket.id,
//         type, // "audio" | "video"
//         enabled,
//       });
//     });

//     // ── END CALL ──────────────────────────────────────────────────────────
//     socket.on("end-call", ({ roomId }) => {
//       socket.to(roomId).emit("call-ended", { by: socket.id });
//       cleanupRoom(socket.id, roomId);
//     });

//     // ── DISCONNECT ────────────────────────────────────────────────────────
//     socket.on("disconnecting", () => {
//       socket.rooms.forEach((roomId) => {
//         if (roomId !== socket.id) {
//           socket.to(roomId).emit("peer-disconnected", { socketId: socket.id });
//           cleanupRoom(socket.id, roomId);
//         }
//       });
//     });

//     socket.on("disconnect", () => {
//       console.log(`❌ Socket disconnected: ${socket.id}`);
//     });
//   });

//   // ── Cleanup helper ────────────────────────────────────────────────────
//   const cleanupRoom = (socketId: string, roomId: string) => {
//     const participants = rooms.get(roomId);
//     if (!participants) return;
//     const updated = participants.filter((p) => p.socketId !== socketId);
//     if (updated.length === 0) {
//       rooms.delete(roomId);
//     } else {
//       rooms.set(roomId, updated);
//     }
//   };
// };

import { Server, Socket } from "socket.io";

interface RoomParticipant {
  socketId: string;
  userId: string;
  role: string;
  name: string;
}

const rooms = new Map<string, RoomParticipant[]>();

export const registerVideoSignaling = (io: Server): void => {
  io.on("connection", (socket: Socket) => {
    console.log(`🔌 Socket connected: ${socket.id}`);

    // ── JOIN ROOM ──────────────────────────────────────────────────────────
    socket.on("join-room", ({ roomId, userId, role, name }) => {
      const participants = rooms.get(roomId) || [];

      // ✅ ENFORCE MAX 2 PARTICIPANTS — reject if room is full
      // Also reject if this userId is already in the room (duplicate connection)
      const alreadyIn = participants.find((p) => p.userId === userId);
      if (!alreadyIn && participants.length >= 2) {
        console.log(`🚫 Room ${roomId} is full. Rejecting: ${name}`);
        socket.emit("room-full");
        return;
      }

      socket.join(roomId);

      // Remove stale entry for same userId, then add fresh one
      const filtered = participants.filter((p) => p.userId !== userId);
      filtered.push({ socketId: socket.id, userId, role, name });
      rooms.set(roomId, filtered);

      console.log(`👤 ${name} (${role}) joined room: ${roomId} [${filtered.length}/2]`);

      // Tell existing participants about the new joiner
      socket.to(roomId).emit("user-joined", {
        socketId: socket.id,
        userId,
        role,
        name,
      });

      // Tell the joiner who is already in the room
      const others = filtered.filter((p) => p.socketId !== socket.id);
      socket.emit("room-participants", others);
    });

    // ── WebRTC OFFER ───────────────────────────────────────────────────────
    socket.on("offer", ({ roomId, targetSocketId, offer, fromName }) => {
      console.log("📤 OFFER from:", socket.id, "to:", targetSocketId || roomId);
      if (targetSocketId) {
        io.to(targetSocketId).emit("offer", { offer, fromSocketId: socket.id, fromName });
      } else if (roomId) {
        socket.to(roomId).emit("offer", { offer, fromSocketId: socket.id, fromName });
      }
    });

    // ── WebRTC ANSWER ──────────────────────────────────────────────────────
    socket.on("answer", ({ roomId, targetSocketId, answer }) => {
      console.log("📥 ANSWER from:", socket.id, "to:", targetSocketId || roomId);
      if (targetSocketId) {
        io.to(targetSocketId).emit("answer", { answer, fromSocketId: socket.id });
      } else if (roomId) {
        socket.to(roomId).emit("answer", { answer, fromSocketId: socket.id });
      }
    });

    // ── ICE CANDIDATE ─────────────────────────────────────────────────────
    socket.on("ice-candidate", ({ roomId, targetSocketId, candidate }) => {
      console.log("🧊 ICE from:", socket.id, "to:", targetSocketId || roomId);
      if (targetSocketId) {
        io.to(targetSocketId).emit("ice-candidate", { candidate, fromSocketId: socket.id });
      } else if (roomId) {
        socket.to(roomId).emit("ice-candidate", { candidate, fromSocketId: socket.id });
      }
    });

    // ── MEDIA TOGGLE ──────────────────────────────────────────────────────
    socket.on("media-toggle", ({ roomId, type, enabled }) => {
      socket.to(roomId).emit("peer-media-toggle", { socketId: socket.id, type, enabled });
    });

    // ── END CALL ──────────────────────────────────────────────────────────
    socket.on("end-call", ({ roomId }) => {
      socket.to(roomId).emit("call-ended", { by: socket.id });
      cleanupRoom(socket.id, roomId);
    });

    // ── DISCONNECT ────────────────────────────────────────────────────────
    socket.on("disconnecting", () => {
      socket.rooms.forEach((roomId) => {
        if (roomId !== socket.id) {
          socket.to(roomId).emit("peer-disconnected", { socketId: socket.id });
          cleanupRoom(socket.id, roomId);
        }
      });
    });

    socket.on("disconnect", () => {
      console.log(`❌ Socket disconnected: ${socket.id}`);
    });
  });

  const cleanupRoom = (socketId: string, roomId: string) => {
    const participants = rooms.get(roomId);
    if (!participants) return;
    const updated = participants.filter((p) => p.socketId !== socketId);
    if (updated.length === 0) {
      rooms.delete(roomId);
      console.log(`🗑️ Room ${roomId} deleted`);
    } else {
      rooms.set(roomId, updated);
    }
  };
};
