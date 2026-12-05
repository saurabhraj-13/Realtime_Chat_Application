require("dotenv").config();
const os = require("os");
const crypto = require("crypto");
const express = require("express");
const http = require("http");
const cors = require("cors");
const mongoose = require("mongoose");
const { Server } = require("socket.io");

const authRoutes = require("./routes/auth");
const deviceTransferRoutes = require("./routes/deviceTransfer");
const chatShareRoutes = require("./routes/chatShare");
const Message = require("./models/Message");

const app = express();
const server = http.createServer(app);

// =====================================================
// HELPER: DETECT LOCAL WI-FI IP ADDRESS
// =====================================================

function getLocalIpAddress() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === "IPv4" && !iface.internal) {
        return iface.address;
      }
    }
  }
  return "localhost";
}

// =====================================================
// MIDDLEWARE
// =====================================================

app.use(cors());
app.use(express.json());
app.use(
  express.urlencoded({
    extended: true
  })
);

// =====================================================
// ROUTES
// =====================================================

app.use("/api/auth", authRoutes);
app.use("/api/device-transfer", deviceTransferRoutes);
app.use("/api/chat-share", chatShareRoutes);

app.get("/", (req, res) => {
  res.send("🚀 ChatWave server is running");
});

app.get("/api/network-info", (req, res) => {
  res.json({
    ip: getLocalIpAddress(),
    port: process.env.PORT || 5000,
    dbConnected: mongoose.connection.readyState === 1
  });
});

// =====================================================
// SOCKET.IO
// =====================================================

const io = new Server(server, {
  maxHttpBufferSize: 10 * 1024 * 1024,
  pingInterval: 5000,
  pingTimeout: 5000,
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

/* =====================================================
   ONLINE USERS & IN-MEMORY SESSIONS
===================================================== */

const onlineUsers = new Map();
const activeSOS = new Map();
const activeLiveLocations = new Map();
const quickChatSessions = new Map();
// In-memory message buffer for Offline / Same-Wi-Fi mode (max 500 messages)
const offlineMessages = [];

function storeOfflineMessage(msg) {
  offlineMessages.push(msg);
  if (offlineMessages.length > 500) {
    offlineMessages.shift();
  }
}

function closeQuickChatSession(sessionId, reason = "closed") {
  const session = quickChatSessions.get(sessionId);

  if (!session) return;

  clearTimeout(session.expiryTimer);

  io.to(`quickchat:${sessionId}`).emit("quick_chat_closed", {
    sessionId,
    reason
  });

  io.in(`quickchat:${sessionId}`).socketsLeave(`quickchat:${sessionId}`);

  quickChatSessions.delete(sessionId);

  console.log("Temporary QR chat ended:", sessionId, reason);
}

const normalizeUsername = (username) => {
  if (!username || typeof username !== "string") {
    return "";
  }
  return username.trim().toLowerCase();
};

const broadcastUsers = () => {
  io.emit("users", Array.from(onlineUsers.keys()));
};

/* =====================================================
   SOCKET CONNECTION
===================================================== */

io.on("connection", (socket) => {
  console.log("User connected:", socket.id);

  /* JOIN */

  socket.on("join", (username) => {
    const cleanUsername = normalizeUsername(username);

    if (!cleanUsername) return;

    if (socket.username && socket.username !== cleanUsername) {
      const oldUser = normalizeUsername(socket.username);
      socket.leave(`user:${oldUser}`);
      if (onlineUsers.get(oldUser) === socket.id) {
        onlineUsers.delete(oldUser);
      }
    }

    socket.username = cleanUsername;
    socket.join(`user:${cleanUsername}`);
    onlineUsers.set(cleanUsername, socket.id);

    console.log(`${cleanUsername} joined ChatWave`);

    socket.emit("active_sos", Array.from(activeSOS.values()));
    socket.emit(
      "active_live_locations",
      Array.from(activeLiveLocations.values())
    );

    broadcastUsers();
  });

  /* LEAVE (ON LOGOUT OR APP CLOSE) */

  socket.on("leave", () => {
    if (!socket.username) return;

    const cleanUsername = normalizeUsername(socket.username);
    socket.leave(`user:${cleanUsername}`);

    const remainingRoomSockets = io.sockets.adapter.rooms.get(
      `user:${cleanUsername}`
    );
    if (!remainingRoomSockets || remainingRoomSockets.size === 0) {
      onlineUsers.delete(cleanUsername);
      activeLiveLocations.delete(cleanUsername);
      activeSOS.delete(cleanUsername);

      io.emit("live_location_stop", { user: cleanUsername });
      io.emit("sos_stop", { user: cleanUsername });
    }

    socket.username = "";
    broadcastUsers();
  });

  /* LOAD SAVED GLOBAL CHAT MESSAGES */

  socket.on("get_messages", async () => {
    try {
      if (mongoose.connection.readyState !== 1) {
        const localGlobal = offlineMessages.filter(
          (m) => m.chatType === "global"
        );
        socket.emit("old_messages", localGlobal);
        return;
      }

      const messages = await Message.find({
        chatType: "global"
      })
        .sort({ time: 1 })
        .limit(200)
        .lean();

      socket.emit("old_messages", messages);
    } catch (error) {
      console.error("Load global messages error:", error);
    }
  });

  /* LOAD SAVED PRIVATE CHAT MESSAGES */

  socket.on("get_private_messages", async (data = {}) => {
    try {
      const currentUser = normalizeUsername(socket.username || data.user);
      const otherUser = normalizeUsername(data.withUser);

      if (!currentUser || !otherUser) {
        socket.emit("private_messages", []);
        return;
      }

      if (mongoose.connection.readyState !== 1) {
        const localPrivate = offlineMessages.filter(
          (m) =>
            m.chatType === "private" &&
            ((m.user === currentUser && m.receiver === otherUser) ||
              (m.user === otherUser && m.receiver === currentUser))
        );
        socket.emit("private_messages", localPrivate);
        return;
      }

      const messages = await Message.find({
        chatType: "private",
        $or: [
          { user: currentUser, receiver: otherUser },
          { user: otherUser, receiver: currentUser }
        ]
      })
        .sort({ time: 1 })
        .limit(200)
        .lean();

      socket.emit("private_messages", messages);
    } catch (error) {
      console.error("Load private messages error:", error);
      socket.emit("private_messages", []);
    }
  });

  /* LOAD SAVED GROUP CHAT MESSAGES */

  socket.on("get_group_messages", async (groupId) => {
    try {
      const cleanGroupId = String(groupId || "").trim();
      if (!cleanGroupId) {
        socket.emit("group_messages", { groupId: cleanGroupId, messages: [] });
        return;
      }

      if (mongoose.connection.readyState !== 1) {
        const localGroup = offlineMessages.filter(
          (m) => m.chatType === "group" && m.groupId === cleanGroupId
        );
        socket.emit("group_messages", {
          groupId: cleanGroupId,
          messages: localGroup
        });
        return;
      }

      const messages = await Message.find({
        chatType: "group",
        groupId: cleanGroupId
      })
        .sort({ time: 1 })
        .limit(200)
        .lean();

      socket.emit("group_messages", { groupId: cleanGroupId, messages });
    } catch (error) {
      console.error("Load group messages error:", error);
    }
  });

  /* =====================================================
     REAL-TIME MESSAGES (GLOBAL, PRIVATE, GROUP)
  ===================================================== */

  socket.on("message", async (data) => {
    try {
      if (!data || !data.user || data.message == null) {
        return;
      }

      const chatType = data.chatType || "global";
      const sender = normalizeUsername(data.user);

      if (!sender) return;

      // Keep sender's personal room active even after a server restart
      socket.username = sender;
      socket.join(`user:${sender}`);
      if (!onlineUsers.has(sender)) {
        onlineUsers.set(sender, socket.id);
        broadcastUsers();
      }

      const messageData = {
        user: sender,
        message: data.message,
        chatType,
        time: data.time ? new Date(data.time) : new Date(),
        receiver: null,
        groupId: null
      };

      if (chatType === "private") {
        const receiver = normalizeUsername(data.receiver);
        if (!receiver || receiver === sender) return;
        messageData.receiver = receiver;
      } else if (chatType === "group") {
        if (!data.groupId) return;
        messageData.groupId = String(data.groupId);
      } else if (chatType !== "global") {
        return;
      }

      let messageToSend = {
        ...messageData,
        _id: crypto.randomBytes(12).toString("hex")
      };

      if (mongoose.connection.readyState === 1) {
        const savedMessage = await Message.create(messageData);
        messageToSend = savedMessage.toObject();
      } else {
        storeOfflineMessage(messageToSend);
      }

      if (chatType === "global") {
        io.emit("message", messageToSend);
        return;
      }

      if (chatType === "private") {
        // Deliver to every active socket/tab of both sender and receiver
        io.to(`user:${sender}`).emit("private_message", messageToSend);
        io.to(`user:${messageData.receiver}`).emit(
          "private_message",
          messageToSend
        );
        return;
      }

      if (chatType === "group") {
        io.to(`group:${messageData.groupId}`).emit(
          "group_message",
          messageToSend
        );
      }
    } catch (error) {
      console.error("Message save/send error:", error);
    }
  });

  /* =====================================================
     CLEAR CHAT MESSAGES FOR EVERYONE
  ===================================================== */

  socket.on("clear_chat", async (data = {}) => {
    try {
      const requester = normalizeUsername(socket.username || data.user);

      if (!requester) {
        socket.emit("clear_chat_error", {
          message: "Unable to identify your ChatWave account. Please reconnect."
        });
        return;
      }

      if (data.chatType === "global") {
        for (let i = offlineMessages.length - 1; i >= 0; i--) {
          if (offlineMessages[i].chatType === "global") {
            offlineMessages.splice(i, 1);
          }
        }

        if (mongoose.connection.readyState === 1) {
          await Message.deleteMany({ chatType: "global" });
        }

        io.emit("chat_cleared", {
          chatType: "global"
        });
        return;
      }

      if (data.chatType === "private") {
        const otherUser = normalizeUsername(data.withUser);

        if (!otherUser || otherUser === requester) {
          socket.emit("clear_chat_error", {
            message: "Please select a valid private conversation."
          });
          return;
        }

        for (let i = offlineMessages.length - 1; i >= 0; i--) {
          const m = offlineMessages[i];
          if (
            m.chatType === "private" &&
            ((m.user === requester && m.receiver === otherUser) ||
              (m.user === otherUser && m.receiver === requester))
          ) {
            offlineMessages.splice(i, 1);
          }
        }

        if (mongoose.connection.readyState === 1) {
          await Message.deleteMany({
            chatType: "private",
            $or: [
              { user: requester, receiver: otherUser },
              { user: otherUser, receiver: requester }
            ]
          });
        }

        const eventData = {
          chatType: "private",
          users: [requester, otherUser]
        };

        io.to(`user:${requester}`).emit("chat_cleared", eventData);
        io.to(`user:${otherUser}`).emit("chat_cleared", eventData);
        return;
      }

      if (data.chatType === "group") {
        const groupId = String(data.groupId || "").trim();

        if (!groupId || !socket.rooms.has(`group:${groupId}`)) {
          socket.emit("clear_chat_error", {
            message: "Please open a group you have joined."
          });
          return;
        }

        for (let i = offlineMessages.length - 1; i >= 0; i--) {
          if (
            offlineMessages[i].chatType === "group" &&
            offlineMessages[i].groupId === groupId
          ) {
            offlineMessages.splice(i, 1);
          }
        }

        if (mongoose.connection.readyState === 1) {
          await Message.deleteMany({
            chatType: "group",
            groupId
          });
        }

        io.to(`group:${groupId}`).emit("chat_cleared", {
          chatType: "group",
          groupId
        });
        return;
      }

      socket.emit("clear_chat_error", {
        message: "Unsupported conversation type."
      });
    } catch (error) {
      console.error("Clear chat error:", error);
      socket.emit("clear_chat_error", {
        message: "Unable to delete messages. Please try again."
      });
    }
  });

  /* JOIN GROUP */

  socket.on("join_group", (groupId) => {
    if (!groupId) return;
    socket.join(`group:${groupId}`);
    socket.emit("group_joined", { groupId });
  });

  /* LEAVE GROUP */

  socket.on("leave_group", (groupId) => {
    if (!groupId) return;
    socket.leave(`group:${groupId}`);
  });

  /* TYPING */

  socket.on("typing", (data) => {
    if (typeof data === "string") {
      socket.broadcast.emit("typing", data);
      return;
    }

    if (!data || !data.user) return;

    const sender = normalizeUsername(data.user);

    if (data.chatType === "private" && data.receiver) {
      const receiver = normalizeUsername(data.receiver);
      io.to(`user:${receiver}`).emit("typing", {
        user: sender,
        chatType: "private"
      });
      return;
    }

    if (data.chatType === "group" && data.groupId) {
      socket.to(`group:${data.groupId}`).emit("typing", {
        user: sender,
        chatType: "group",
        groupId: data.groupId
      });
      return;
    }

    socket.broadcast.emit("typing", sender);
  });

  /* STOP TYPING */

  socket.on("stop_typing", (data) => {
    if (typeof data === "string") {
      socket.broadcast.emit("stop_typing", data);
      return;
    }

    if (!data || !data.user) return;

    const sender = normalizeUsername(data.user);

    if (data.chatType === "private" && data.receiver) {
      const receiver = normalizeUsername(data.receiver);
      io.to(`user:${receiver}`).emit("stop_typing", {
        user: sender,
        chatType: "private"
      });
      return;
    }

    if (data.chatType === "group" && data.groupId) {
      socket.to(`group:${data.groupId}`).emit("stop_typing", {
        user: sender,
        chatType: "group",
        groupId: data.groupId
      });
      return;
    }

    socket.broadcast.emit("stop_typing", sender);
  });

  /* LIVE LOCATION */

  socket.on("live_location", (data) => {
    if (
      !data ||
      !data.user ||
      data.latitude === undefined ||
      data.longitude === undefined
    ) {
      return;
    }

    const locationData = {
      type: "live_location",
      user: normalizeUsername(data.user),
      latitude: Number(data.latitude),
      longitude: Number(data.longitude),
      time: data.time || new Date().toISOString()
    };

    activeLiveLocations.set(locationData.user, locationData);
    io.emit("live_location", locationData);
  });

  /* STOP LIVE LOCATION */

  socket.on("live_location_stop", (data) => {
    if (!data || !data.user) return;
    const user = normalizeUsername(data.user);
    activeLiveLocations.delete(user);
    io.emit("live_location_stop", { user });
  });

  /* SOS ALERT */

  socket.on("sos_alert", (data) => {
    if (
      !data ||
      !data.user ||
      data.latitude === undefined ||
      data.longitude === undefined
    ) {
      return;
    }

    const user = normalizeUsername(data.user);

    const sosData = {
      type: "sos_alert",
      user,
      latitude: Number(data.latitude),
      longitude: Number(data.longitude),
      time: data.time || new Date().toISOString()
    };

    activeSOS.set(user, sosData);

    activeLiveLocations.set(user, {
      type: "live_location",
      user,
      latitude: sosData.latitude,
      longitude: sosData.longitude,
      time: sosData.time
    });

    io.emit("sos_alert", sosData);
    io.emit("live_location", activeLiveLocations.get(user));
  });

  /* STOP SOS */

  socket.on("sos_stop", (data) => {
    if (!data || !data.user) return;
    const user = normalizeUsername(data.user);
    activeSOS.delete(user);
    activeLiveLocations.delete(user);
    io.emit("sos_stop", { user });
    io.emit("live_location_stop", { user });
  });

  /* =====================================================
     TEMPORARY QR & SAME-WI-FI QUICK CHAT (RAM ONLY)
  ===================================================== */

  socket.on("quick_chat_create", (dataOrCallback, maybeCallback) => {
    const callback =
      typeof dataOrCallback === "function" ? dataOrCallback : maybeCallback;
    const payload =
      typeof dataOrCallback === "object" && dataOrCallback !== null
        ? dataOrCallback
        : {};

    const username = normalizeUsername(socket.username || payload.username);

    if (!username) {
      if (typeof callback === "function") {
        callback({ ok: false, message: "Please log in or enter a name first." });
      }
      return;
    }

    socket.username = username;

    const sessionId = crypto.randomBytes(32).toString("hex");
    const joinCode = sessionId.slice(0, 6).toUpperCase();
    const room = `quickchat:${sessionId}`;

    const session = {
      owner: username,
      joinCode,
      participants: new Map(),
      expiryTimer: null
    };

    session.participants.set(socket.id, username);
    quickChatSessions.set(sessionId, session);

    if (!socket.quickChatIds) socket.quickChatIds = new Set();
    socket.quickChatIds.add(sessionId);
    socket.join(room);

    session.expiryTimer = setTimeout(() => {
      closeQuickChatSession(sessionId, "expired");
    }, 15 * 60 * 1000);

    if (typeof callback === "function") {
      callback({
        ok: true,
        sessionId,
        joinCode,
        expiresIn: 15 * 60
      });
    }
  });

  socket.on("quick_chat_join", (data, callback) => {
    const username = normalizeUsername(socket.username || data?.username);
    const rawCode = String(data?.sessionId || "").trim();

    const reply = (result) => {
      if (typeof callback === "function") callback(result);
    };

    if (!username || !rawCode) {
      reply({ ok: false, message: "Enter a valid QR code or 6-character code." });
      return;
    }

    socket.username = username;

    let targetSessionId = "";
    let session = null;

    if (/^[a-f0-9]{64}$/i.test(rawCode)) {
      targetSessionId = rawCode.toLowerCase();
      session = quickChatSessions.get(targetSessionId);
    } else if (/^[a-f0-9]{6}$/i.test(rawCode)) {
      const upperCode = rawCode.toUpperCase();
      for (const [id, s] of quickChatSessions.entries()) {
        if (s.joinCode === upperCode) {
          targetSessionId = id;
          session = s;
          break;
        }
      }
    }

    if (!session) {
      reply({
        ok: false,
        message: "This QR chat has expired, closed, or the code is invalid."
      });
      return;
    }

    if (session.participants.has(socket.id)) {
      reply({ ok: true, sessionId: targetSessionId, joinCode: session.joinCode });
      return;
    }

    if (username === session.owner) {
      reply({
        ok: false,
        message: "Join from the other person's device or use a different name."
      });
      return;
    }

    if (session.participants.size >= 2) {
      reply({
        ok: false,
        message: "This temporary chat already has two participants."
      });
      return;
    }

    session.participants.set(socket.id, username);
    if (!socket.quickChatIds) socket.quickChatIds = new Set();
    socket.quickChatIds.add(targetSessionId);
    socket.join(`quickchat:${targetSessionId}`);

    io.to(`quickchat:${targetSessionId}`).emit("quick_chat_ready", {
      sessionId: targetSessionId,
      joinCode: session.joinCode,
      participants: Array.from(session.participants.values())
    });

    reply({
      ok: true,
      sessionId: targetSessionId,
      joinCode: session.joinCode,
      participants: Array.from(session.participants.values())
    });
  });

  socket.on("quick_chat_message", (data) => {
    const sessionId = data?.sessionId;
    const session = quickChatSessions.get(sessionId);

    if (
      !session ||
      !session.participants.has(socket.id) ||
      typeof data?.message !== "string"
    ) {
      return;
    }

    const message = data.message.trim();
    if (!message || message.length > 4000) return;

    io.to(`quickchat:${sessionId}`).emit("quick_chat_message", {
      sessionId,
      user: normalizeUsername(socket.username),
      message,
      time: new Date().toISOString()
    });
  });

  socket.on("quick_chat_close", (data) => {
    const sessionId = data?.sessionId;
    const session = quickChatSessions.get(sessionId);

    if (session && session.participants.has(socket.id)) {
      closeQuickChatSession(sessionId, "closed");
    }
  });

  /* DISCONNECT */

  socket.on("disconnect", () => {
    console.log("User disconnected:", socket.id);

    if (socket.quickChatIds) {
      for (const qId of socket.quickChatIds) {
        const session = quickChatSessions.get(qId);
        if (session && session.participants.has(socket.id)) {
          closeQuickChatSession(qId, "disconnected");
        }
      }
    }

    if (socket.username) {
      const username = normalizeUsername(socket.username);
      const remainingRoomSockets = io.sockets.adapter.rooms.get(
        `user:${username}`
      );

      if (!remainingRoomSockets || remainingRoomSockets.size === 0) {
        onlineUsers.delete(username);
        activeLiveLocations.delete(username);
        activeSOS.delete(username);

        io.emit("live_location_stop", { user: username });
        io.emit("sos_stop", { user: username });
      }
    }

    broadcastUsers();
  });
});

/* =====================================================
   START SERVER FIRST, THEN CONNECT MONGODB
===================================================== */

const PORT = process.env.PORT || 5000;

server.listen(PORT, "0.0.0.0", () => {
  console.log(`ChatWave server running on http://${getLocalIpAddress()}:${PORT}`);
});

mongoose
  .connect(process.env.MONGODB_URI, {
    serverSelectionTimeoutMS: 5000
  })
  .then(async () => {
    console.log("MongoDB connected");

    try {
      const usersCollection = mongoose.connection.collection("users");
      const indexes = await usersCollection.indexes();

      for (const idx of indexes) {
        if (idx.key && idx.key.email !== undefined) {
          await usersCollection.dropIndex(idx.name);
          console.log("Dropped stale index:", idx.name);
        }
      }
    } catch (err) {
      console.log("Index cleanup note:", err.message);
    }
  })
  .catch((error) => {
    console.warn(
      "Running in Offline/LAN Mode (MongoDB unreachable):",
      error.message
    );
  });