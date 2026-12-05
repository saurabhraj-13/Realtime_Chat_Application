import ChatShare from "./ChatShare";
import ChatSidebar from "./components/chat/ChatSidebar";
import AccountModal from "./components/AccountModal";

import React, { useEffect, useRef, useState } from "react";

import socket from "./socket";

import { MapContainer, TileLayer, Marker, Popup } from "react-leaflet";

import L from "leaflet";

import "leaflet/dist/leaflet.css";

delete L.Icon.Default.prototype._getIconUrl;

L.Icon.Default.mergeOptions({
  iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png"
});

const EMOJI_LIST = [
  "😀", "😂", "🥰", "😍", "😎", "🥳",
  "😭", "😡", "👍", "👎", "👏", "🙏",
  "❤️", "🔥", "🎉", "💯", "✅", "🤝",
  "🤔", "😴", "🚀", "💻", "📱", "✨"
];

function isSameMessage(a, b) {
  if (a._id && b._id) return String(a._id) === String(b._id);
  return (
    String(a.user || "").toLowerCase() === String(b.user || "").toLowerCase() &&
    String(a.receiver || "").toLowerCase() === String(b.receiver || "").toLowerCase() &&
    String(a.message || "") === String(b.message || "") &&
    String(a.time || "") === String(b.time || "")
  );
}

function Chat({ username, onDeviceTransfer, user, onLogout, onUserUpdated }) {
  const [message, setMessage] = useState("");
  const [messageList, setMessageList] = useState([]);
  const [users, setUsers] = useState([]);
  const [typingUser, setTypingUser] = useState("");
  const [darkMode, setDarkMode] = useState(localStorage.getItem("chatTheme") === "dark");
  const [connected, setConnected] = useState(socket.connected);
  const [chatMode, setChatMode] = useState("global");
  const [selectedUser, setSelectedUser] = useState("");
  const [groupId, setGroupId] = useState("");
  const [groupMessages, setGroupMessages] = useState([]);
  const [privateMessages, setPrivateMessages] = useState([]);
  const [locationLoading, setLocationLoading] = useState(false);
  const [liveLocationActive, setLiveLocationActive] = useState(false);
  const [locationError, setLocationError] = useState("");
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [showChatShare, setShowChatShare] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [activeLiveLocations, setActiveLiveLocations] = useState({});
  const [activeSOS, setActiveSOS] = useState({});

  const isOfflineMode = Boolean(
    user?.isOffline ||
      (() => {
        try {
          const saved = JSON.parse(sessionStorage.getItem("user") || "null");
          return Boolean(saved?.isOffline);
        } catch {
          return false;
        }
      })()
  );

  const messagesRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const watchIdRef = useRef(null);
  const userMenuRef = useRef(null);
  const emojiPickerRef = useRef(null);
  const fileInputRef = useRef(null);
  const selectedUserRef = useRef("");
  const chatModeRef = useRef("global");
  const groupIdRef = useRef("");

  useEffect(() => {
    selectedUserRef.current = selectedUser;
  }, [selectedUser]);

  useEffect(() => {
    chatModeRef.current = chatMode;
  }, [chatMode]);

  useEffect(() => {
    groupIdRef.current = groupId;
  }, [groupId]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target)) {
        setShowUserMenu(false);
      }
      if (emojiPickerRef.current && !emojiPickerRef.current.contains(event.target)) {
        setShowEmojiPicker(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleCleanLogout = () => {
    const currentUsername = username;

    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (activeSOS[currentUsername]) {
      socket.emit("sos_stop", { user: currentUsername });
    }
    if (activeSOS[currentUsername] || liveLocationActive) {
      socket.emit("live_location_stop", { user: currentUsername });
    }
    socket.emit("leave");
    setLiveLocationActive(false);
    setShowUserMenu(false);
    setMobileSidebarOpen(false);
    if (typeof onLogout === "function") onLogout();
  };

  useEffect(() => {
    const handleAppClose = () => {
      socket.emit("leave");
      if (user?.isOffline) {
        sessionStorage.removeItem("user");
        sessionStorage.removeItem("token");
        localStorage.removeItem("user");
        localStorage.removeItem("token");
      }
    };

    window.addEventListener("beforeunload", handleAppClose);
    window.addEventListener("pagehide", handleAppClose);

    return () => {
      window.removeEventListener("beforeunload", handleAppClose);
      window.removeEventListener("pagehide", handleAppClose);
    };
  }, [user]);

  const getAvatar = (name) => {
    if (!name) return "U";
    return name.charAt(0).toUpperCase();
  };

  const formatTime = (time) => {
    if (!time) return "";
    const date = new Date(time);
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  };

  const getFileData = (msg) => {
    if (!msg || msg.message == null) return null;
    try {
      const data = typeof msg.message === "string" ? JSON.parse(msg.message) : msg.message;
      if (data && data.type === "file" && data.fileData && data.fileName) {
        return {
          type: "file",
          fileName: String(data.fileName),
          fileType: String(data.fileType || "application/octet-stream"),
          fileSize: Number(data.fileSize || 0),
          fileData: String(data.fileData)
        };
      }
    } catch (error) {}
    return null;
  };

  const formatFileSize = (bytes) => {
    if (!bytes || bytes <= 0) return "";
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const openGoogleMaps = (latitude, longitude) => {
    const lat = Number(latitude);
    const lng = Number(longitude);
    if (Number.isNaN(lat) || Number.isNaN(lng)) {
      alert("Invalid location.");
      return;
    }
    const googleMapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
    window.open(googleMapsUrl, "_blank", "noopener,noreferrer");
  };

  const getCurrentMessages = () => {
    const me = String(username || "").trim().toLowerCase();

    if (chatMode === "private") {
      const partner = String(selectedUser || "").trim().toLowerCase();
      if (!partner) return [];
      return privateMessages.filter((msg) => {
        const sender = String(msg.user || "").trim().toLowerCase();
        const receiver = String(msg.receiver || "").trim().toLowerCase();
        return (
          (sender === me && receiver === partner) ||
          (sender === partner && receiver === me)
        );
      });
    }

    if (chatMode === "group") {
      const activeGroup = String(groupId || "").trim();
      if (!activeGroup) return [];
      return groupMessages.filter(
        (msg) => String(msg.groupId || "").trim() === activeGroup
      );
    }

    return messageList.filter(
      (msg) => !msg.chatType || msg.chatType === "global"
    );
  };

  useEffect(() => {
    const handleConnect = () => {
      setConnected(true);
      if (username) {
        socket.emit("join", username);
        socket.emit("get_messages");
      }
      if (chatModeRef.current === "private" && selectedUserRef.current) {
        socket.emit("get_private_messages", {
          user: username,
          withUser: selectedUserRef.current
        });
      }
      if (chatModeRef.current === "group" && groupIdRef.current) {
        socket.emit("join_group", groupIdRef.current);
        socket.emit("get_group_messages", groupIdRef.current);
      }
    };

    const handleDisconnect = () => setConnected(false);

    const handleMessage = (data) => {
      if (!data || data.chatType === "private" || data.chatType === "group") return;
      setMessageList((list) => {
        if (list.some((item) => isSameMessage(item, data))) return list;
        return [...list, data];
      });
      if (data.user !== username && "Notification" in window && Notification.permission === "granted") {
        const file = getFileData(data);
        new Notification(`${data.user} sent a message`, {
          body: file ? `📎 ${file.fileName}` : String(data.message)
        });
      }
    };

    const handleUsers = (userList) => {
      setUsers(Array.isArray(userList) ? userList : []);
    };

    const handlePrivateMessage = (data) => {
      if (!data) return;

      const me = String(username || "").trim().toLowerCase();
      const msgSender = String(data.user || "").trim().toLowerCase();
      const msgReceiver = String(data.receiver || "").trim().toLowerCase();

      if (msgSender !== me && msgReceiver !== me) return;

      setPrivateMessages((list) => {
        if (list.some((item) => isSameMessage(item, data))) return list;
        return [...list, data];
      });

      if (msgSender !== me && "Notification" in window && Notification.permission === "granted") {
        const file = getFileData(data);
        new Notification(`💬 Private message from ${data.user}`, {
          body: file ? `📎 ${file.fileName}` : String(data.message)
        });
      }
    };

    const handleGroupMessage = (data) => {
      if (!data) return;
      setGroupMessages((list) => {
        if (list.some((item) => isSameMessage(item, data))) return list;
        return [...list, data];
      });
    };

    const handlePrivateMessages = (messages) => {
      if (!Array.isArray(messages)) return;
      setPrivateMessages((prev) => {
        const merged = [...prev];
        messages.forEach((msg) => {
          if (!merged.some((item) => isSameMessage(item, msg))) {
            merged.push(msg);
          }
        });
        return merged;
      });
    };

    const handleGroupMessages = (data) => {
      if (!data || String(data.groupId) !== String(groupIdRef.current)) return;
      setGroupMessages(Array.isArray(data.messages) ? data.messages : []);
    };

    const handleOldMessages = (messages) => {
      setMessageList(Array.isArray(messages) ? messages : []);
    };

    const handleTyping = (data) => {
      let name = "";
      if (typeof data === "string") name = data;
      else if (data && data.user) name = data.user;
      if (!name || name === username) return;
      setTypingUser(name);
    };

    const handleStopTyping = () => setTypingUser("");

    const handleActiveSOS = (list) => {
      if (!Array.isArray(list)) return;
      const sosMap = {};
      list.forEach((item) => {
        if (item && item.user) {
          sosMap[item.user] = {
            ...item,
            latitude: Number(item.latitude),
            longitude: Number(item.longitude)
          };
        }
      });
      setActiveSOS(sosMap);
    };

    const handleActiveLiveLocations = (list) => {
      if (!Array.isArray(list)) return;
      const locationMap = {};
      list.forEach((item) => {
        if (item && item.user) {
          locationMap[item.user] = {
            ...item,
            latitude: Number(item.latitude),
            longitude: Number(item.longitude)
          };
        }
      });
      setActiveLiveLocations(locationMap);
    };

    const handleLiveLocation = (data) => {
      if (!data || !data.user || data.latitude === undefined || data.longitude === undefined) return;
      const locationData = {
        type: "live_location",
        user: data.user,
        latitude: Number(data.latitude),
        longitude: Number(data.longitude),
        time: data.time
      };
      setActiveLiveLocations((current) => ({ ...current, [data.user]: locationData }));
    };

    const handleLiveLocationStop = (data) => {
      if (!data || !data.user) return;
      setActiveLiveLocations((current) => {
        const updated = { ...current };
        delete updated[data.user];
        return updated;
      });
    };

    const handleSOS = (data) => {
      if (!data || !data.user) return;
      const sosData = {
        ...data,
        latitude: Number(data.latitude),
        longitude: Number(data.longitude)
      };
      setActiveSOS((current) => ({ ...current, [data.user]: sosData }));
      setActiveLiveLocations((current) => ({
        ...current,
        [data.user]: {
          type: "live_location",
          user: data.user,
          latitude: Number(data.latitude),
          longitude: Number(data.longitude),
          time: data.time
        }
      }));
      if (data.user !== username && "Notification" in window && Notification.permission === "granted") {
        new Notification(`🚨 SOS ALERT from ${data.user}`, {
          body: "Emergency! Live location is being shared."
        });
      }
    };

    const handleSOSStop = (data) => {
      if (!data || !data.user) return;
      setActiveSOS((current) => {
        const updated = { ...current };
        delete updated[data.user];
        return updated;
      });
      setActiveLiveLocations((current) => {
        const updated = { ...current };
        delete updated[data.user];
        return updated;
      });
    };

    socket.on("connect", handleConnect);
    socket.on("disconnect", handleDisconnect);
    socket.on("old_messages", handleOldMessages);
    socket.on("message", handleMessage);
    socket.on("users", handleUsers);
    socket.on("private_message", handlePrivateMessage);
    socket.on("private_messages", handlePrivateMessages);
    socket.on("group_message", handleGroupMessage);
    socket.on("group_messages", handleGroupMessages);
    socket.on("typing", handleTyping);
    socket.on("stop_typing", handleStopTyping);
    socket.on("active_sos", handleActiveSOS);
    socket.on("active_live_locations", handleActiveLiveLocations);
    socket.on("live_location", handleLiveLocation);
    socket.on("live_location_stop", handleLiveLocationStop);
    socket.on("sos_alert", handleSOS);
    socket.on("sos_stop", handleSOSStop);

    if (socket.connected) handleConnect();

    return () => {
      socket.off("connect", handleConnect);
      socket.off("disconnect", handleDisconnect);
      socket.off("old_messages", handleOldMessages);
      socket.off("message", handleMessage);
      socket.off("users", handleUsers);
      socket.off("private_message", handlePrivateMessage);
      socket.off("private_messages", handlePrivateMessages);
      socket.off("group_message", handleGroupMessage);
      socket.off("group_messages", handleGroupMessages);
      socket.off("typing", handleTyping);
      socket.off("stop_typing", handleStopTyping);
      socket.off("active_sos", handleActiveSOS);
      socket.off("active_live_locations", handleActiveLiveLocations);
      socket.off("live_location", handleLiveLocation);
      socket.off("live_location_stop", handleLiveLocationStop);
      socket.off("sos_alert", handleSOS);
      socket.off("sos_stop", handleSOSStop);
    };
  }, [username]);

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (messagesRef.current) {
      messagesRef.current.scrollTo({
        top: messagesRef.current.scrollHeight,
        behavior: "smooth"
      });
    }
  }, [messageList, privateMessages, groupMessages, activeLiveLocations, activeSOS, chatMode, selectedUser]);

  useEffect(() => {
    const handleChatCleared = (data) => {
      if (!data) return;

      if (data.chatType === "global") {
        setMessageList([]);
        return;
      }

      if (data.chatType === "private") {
        const participants = (data.users || []).map((name) =>
          String(name).toLowerCase()
        );

        setPrivateMessages((prev) =>
          prev.filter((msg) => {
            const s = String(msg.user || "").toLowerCase();
            const r = String(msg.receiver || "").toLowerCase();
            return !(participants.includes(s) && participants.includes(r));
          })
        );
        return;
      }

      if (
        data.chatType === "group" &&
        chatMode === "group" &&
        String(data.groupId) === String(groupId)
      ) {
        setGroupMessages([]);
      }
    };

    const handleClearError = (data) => {
      alert(data?.message || "Unable to clear this conversation.");
    };

    socket.on("chat_cleared", handleChatCleared);
    socket.on("clear_chat_error", handleClearError);

    return () => {
      socket.off("chat_cleared", handleChatCleared);
      socket.off("clear_chat_error", handleClearError);
    };
  }, [chatMode, groupId]);

  const openGlobalChat = () => {
    if (chatMode === "group" && groupId) socket.emit("leave_group", groupId);
    setChatMode("global");
    setSelectedUser("");
    selectedUserRef.current = "";
    setGroupId("");
    setTypingUser("");
    setMobileSidebarOpen(false);
    socket.emit("get_messages");
  };

  const openPrivateChat = (targetUser) => {
    const cleanTarget = String(targetUser || "")
      .replace(/\s*\(you\)\s*$/i, "")
      .trim();

    if (!cleanTarget || cleanTarget.toLowerCase() === String(username || "").toLowerCase()) {
      return;
    }

    if (chatMode === "group" && groupId) socket.emit("leave_group", groupId);
    setChatMode("private");
    setSelectedUser(cleanTarget);
    selectedUserRef.current = cleanTarget;
    setGroupId("");
    setTypingUser("");
    setMobileSidebarOpen(false);
    socket.emit("get_private_messages", { user: username, withUser: cleanTarget });
  };

  const openGroupChat = () => {
    const id = window.prompt("Enter Group ID");
    if (!id) return;
    const cleanId = id.trim();
    if (!cleanId) return;
    if (chatMode === "group" && groupId && groupId !== cleanId) socket.emit("leave_group", groupId);
    setChatMode("group");
    setSelectedUser("");
    selectedUserRef.current = "";
    setGroupId(cleanId);
    setGroupMessages([]);
    setTypingUser("");
    setMobileSidebarOpen(false);
    socket.emit("join_group", cleanId);
    socket.emit("get_group_messages", cleanId);
  };

  const sendMessage = () => {
    const text = message.trim();
    if (!text) return;
    if (!socket.connected) {
      alert("Chat server is disconnected. Please try again.");
      return;
    }
    let payload;
    if (chatMode === "global") {
      payload = {
        user: username,
        message: text,
        chatType: "global",
        time: new Date().toISOString()
      };
    } else if (chatMode === "private") {
      if (!selectedUser) {
        alert("Please select a user first.");
        return;
      }
      payload = {
        user: username,
        message: text,
        chatType: "private",
        receiver: selectedUser,
        time: new Date().toISOString()
      };
    } else if (chatMode === "group") {
      if (!groupId) {
        alert("Please open a group first.");
        return;
      }
      payload = {
        user: username,
        message: text,
        chatType: "group",
        groupId: groupId,
        time: new Date().toISOString()
      };
    } else {
      return;
    }

    socket.emit("message", payload);
    setMessage("");
    setShowEmojiPicker(false);
  };

  const handleFileSelect = (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (!socket.connected) {
      alert("Chat server is disconnected. Please try again.");
      return;
    }

    if (chatMode === "private" && !selectedUser) {
      alert("Please select a user first.");
      return;
    }

    if (chatMode === "group" && !groupId) {
      alert("Please open a group first.");
      return;
    }

    const maxSizeBytes = 5 * 1024 * 1024;
    if (file.size > maxSizeBytes) {
      alert("File is too large. Please select a file smaller than 5 MB.");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const filePayload = {
        type: "file",
        fileName: file.name,
        fileType: file.type || "application/octet-stream",
        fileSize: file.size,
        fileData: reader.result
      };

      const payload = {
        user: username,
        message: JSON.stringify(filePayload),
        chatType: chatMode,
        time: new Date().toISOString()
      };

      if (chatMode === "private") {
        payload.receiver = selectedUser;
      } else if (chatMode === "group") {
        payload.groupId = groupId;
      }

      socket.emit("message", payload);
    };

    reader.onerror = () => {
      alert("Unable to read the selected file. Please try again.");
    };

    reader.readAsDataURL(file);
  };

  const sendLiveLocationUpdate = (position) => {
    const latitude = position.coords.latitude;
    const longitude = position.coords.longitude;
    const data = {
      type: "live_location",
      user: username,
      latitude,
      longitude,
      time: new Date().toISOString()
    };
    setActiveLiveLocations((current) => ({ ...current, [username]: data }));
    socket.emit("live_location", data);
  };

  const startLiveLocation = () => {
    if (!navigator.geolocation) {
      alert("Live location is not supported by your browser.");
      return;
    }
    if (!socket.connected) {
      alert("Chat server is disconnected. Please try again.");
      return;
    }

    setLocationLoading(true);
    setLocationError("");

    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        sendLiveLocationUpdate(position);
        setLiveLocationActive(true);
        setLocationLoading(false);
      },
      (error) => {
        console.error("Live location error:", error);
        setLocationLoading(false);
        setLiveLocationActive(false);
        if (error.code === 1) {
          setLocationError(
            "Location permission was denied (or blocked on non-HTTPS mobile IP)."
          );
        } else if (error.code === 2) {
          setLocationError("Unable to determine your location. Turn on GPS/Location.");
        } else if (error.code === 3) {
          setLocationError("Location request timed out. Please try again.");
        } else {
          setLocationError("Unable to get live location.");
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );

    watchIdRef.current = watchId;
  };

  const stopLiveLocation = () => {
    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    socket.emit("live_location_stop", { user: username });
    setLiveLocationActive(false);
    setActiveLiveLocations((current) => {
      const updated = { ...current };
      delete updated[username];
      return updated;
    });
    setLocationLoading(false);
  };

  const handleLocationButton = () => {
    if (liveLocationActive) {
      stopLiveLocation();
    } else {
      startLiveLocation();
    }
  };

  const startSOS = () => {
    if (!navigator.geolocation) {
      alert("Your browser does not support location.");
      return;
    }
    const confirmSOS = window.confirm(
      "🚨 EMERGENCY SOS\n\n" +
      "This will:\n" +
      "• Alert all online ChatWave users\n" +
      "• Show your SOS on their chat\n" +
      "• Start sharing your live location\n" +
      "• Continue until you stop SOS\n\n" +
      "Are you sure you want to activate SOS?"
    );
    if (!confirmSOS) return;
    setMobileSidebarOpen(false);
    setLocationLoading(true);
    setLocationError("");
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const latitude = position.coords.latitude;
        const longitude = position.coords.longitude;
        const time = new Date().toISOString();
        const sosData = { type: "sos_alert", user: username, latitude, longitude, time };
        setActiveSOS((current) => ({ ...current, [username]: sosData }));
        setActiveLiveLocations((current) => ({
          ...current,
          [username]: { type: "live_location", user: username, latitude, longitude, time }
        }));
        socket.emit("sos_alert", sosData);
        if (watchIdRef.current !== null) {
          navigator.geolocation.clearWatch(watchIdRef.current);
        }
        const watchId = navigator.geolocation.watchPosition(
          (livePosition) => sendLiveLocationUpdate(livePosition),
          (error) => {
            console.error("SOS live location error:", error);
            setLocationError("SOS is active, but live location could not be updated.");
          },
          { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
        );
        watchIdRef.current = watchId;
        setLiveLocationActive(true);
        setLocationLoading(false);
      },
      (error) => {
        console.error("SOS location error:", error);
        setLocationLoading(false);
        if (error.code === 1) {
          setLocationError("SOS cancelled because location permission was denied.");
        } else {
          setLocationError("Unable to get your location. SOS was not activated.");
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  };

  const stopSOS = () => {
    const confirmStop = window.confirm("Stop SOS and stop sharing your live location?");
    if (!confirmStop) return;
    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    socket.emit("sos_stop", { user: username });
    socket.emit("live_location_stop", { user: username });
    setActiveSOS((current) => {
      const updated = { ...current };
      delete updated[username];
      return updated;
    });
    setActiveLiveLocations((current) => {
      const updated = { ...current };
      delete updated[username];
      return updated;
    });
    setLiveLocationActive(false);
    setLocationLoading(false);
  };

  const handleMessageKeyDown = (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      sendMessage();
    }
  };

  const handleTyping = (event) => {
    const value = event.target.value;
    setMessage(value);
    if (chatMode === "private") {
      socket.emit("typing", { user: username, chatType: "private", receiver: selectedUser });
    } else if (chatMode === "group") {
      socket.emit("typing", { user: username, chatType: "group", groupId });
    } else {
      socket.emit("typing", { user: username, chatType: "global" });
    }
    clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      if (chatMode === "private") {
        socket.emit("stop_typing", { user: username, chatType: "private", receiver: selectedUser });
      } else if (chatMode === "group") {
        socket.emit("stop_typing", { user: username, chatType: "group", groupId });
      } else {
        socket.emit("stop_typing", { user: username, chatType: "global" });
      }
    }, 1000);
  };

  const clearChat = () => {
    const confirmClear = window.confirm(
      "Permanently delete all messages in this conversation for everyone?\n\n" +
      "This cannot be undone."
    );

    if (!confirmClear) return;

    if (!socket.connected) {
      alert("Chat server is disconnected. Please try again.");
      return;
    }

    setMobileSidebarOpen(false);

    if (chatMode === "global") {
      socket.emit("clear_chat", {
        user: username,
        chatType: "global"
      });
    } else if (chatMode === "private") {
      if (!selectedUser) {
        alert("Please open a private chat first.");
        return;
      }

      socket.emit("clear_chat", {
        user: username,
        chatType: "private",
        withUser: selectedUser
      });
    } else if (chatMode === "group") {
      if (!groupId) {
        alert("Please open a group first.");
        return;
      }

      socket.emit("clear_chat", {
        user: username,
        chatType: "group",
        groupId
      });
    }
  };

  const toggleTheme = () => {
    setDarkMode((previous) => {
      const newMode = !previous;
      localStorage.setItem("chatTheme", newMode ? "dark" : "light");
      return newMode;
    });
  };

  const enableNotifications = async () => {
    if ("Notification" in window && Notification.permission === "default") {
      await Notification.requestPermission();
    }
  };

  const currentMessages = getCurrentMessages();

  const getChatTitle = () => {
    if (chatMode === "private") return `Chat with ${selectedUser}`;
    if (chatMode === "group") return `Group: ${groupId}`;
    return "Global Chat";
  };

  const containerClassName = [
    "chat-container",
    darkMode ? "dark" : "",
    mobileSidebarOpen ? "sidebar-open" : ""
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={containerClassName}>
      {mobileSidebarOpen && (
        <div
          className="mobile-sidebar-backdrop"
          onClick={() => setMobileSidebarOpen(false)}
        />
      )}

      <ChatSidebar
        username={username}
        users={users}
        darkMode={darkMode}
        toggleTheme={toggleTheme}
        openGlobalChat={openGlobalChat}
        openGroupChat={openGroupChat}
        openPrivateChat={openPrivateChat}
        onOpenAccount={() => {
          setMobileSidebarOpen(false);
          setShowAccountModal(true);
        }}
        chatMode={chatMode}
        isOfflineMode={isOfflineMode}
        startSOS={startSOS}
        stopSOS={stopSOS}
        activeSOS={activeSOS}
        locationLoading={locationLoading}
        clearChat={clearChat}
        enableNotifications={enableNotifications}
        getAvatar={getAvatar}
      />

      <main className="chat-box">
        <header className="chat-header">
          <div className="header-user">
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setMobileSidebarOpen((prev) => !prev)}
              aria-label="Open menu"
              title="Open menu"
            >
              ☰
            </button>

            <div className="avatar small-avatar">
              {getAvatar(chatMode === "private" ? selectedUser : username)}
            </div>

            <div className="header-title-wrap">
              <div className="header-title-row">
                <h2 style={{ margin: 0 }}>{getChatTitle()}</h2>
                <span
                  className="mode-pill"
                  style={{
                    padding: "3px 10px",
                    borderRadius: "999px",
                    fontSize: "12px",
                    fontWeight: 700,
                    letterSpacing: "0.3px",
                    background: isOfflineMode
                      ? "rgba(245, 158, 11, 0.18)"
                      : "rgba(37, 211, 102, 0.18)",
                    color: isOfflineMode ? "#fbbf24" : "#25d366",
                    border: isOfflineMode
                      ? "1px solid rgba(245, 158, 11, 0.45)"
                      : "1px solid rgba(37, 211, 102, 0.45)"
                  }}
                >
                  {isOfflineMode
                    ? "📶 Offline / Same-Wi-Fi Mode"
                    : "☁️ Online Mode"}
                </span>
              </div>

              <span className={connected ? "connection online" : "connection offline"}>
                {connected
                  ? `● ${users.length} online${isOfflineMode ? " on local Wi-Fi" : ""}`
                  : "● Disconnected"}
              </span>
            </div>
          </div>

          <div className="header-right">
            <div
              ref={userMenuRef}
              style={{ position: "relative", display: "inline-block" }}
            >
              <button
                type="button"
                className="header-username"
                onClick={() => setShowUserMenu((prev) => !prev)}
                title="Account & Logout"
                style={{
                  cursor: "pointer",
                  border: "1px solid rgba(255, 255, 255, 0.14)",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px"
                }}
              >
                <span className="header-username-text">@{username}</span>
                <span style={{ fontSize: "11px" }}>▾</span>
              </button>

              {showUserMenu && (
                <div
                  style={{
                    position: "absolute",
                    right: 0,
                    top: "calc(100% + 8px)",
                    background: darkMode ? "#233138" : "#ffffff",
                    border: darkMode ? "1px solid #3b4a54" : "1px solid #d1d5db",
                    borderRadius: "10px",
                    padding: "6px",
                    minWidth: "150px",
                    boxShadow: "0 8px 20px rgba(0, 0, 0, 0.28)",
                    zIndex: 1000
                  }}
                >
                  <button
                    type="button"
                    onClick={handleCleanLogout}
                    style={{
                      width: "100%",
                      padding: "9px 12px",
                      border: "none",
                      borderRadius: "7px",
                      background: "#ef4444",
                      color: "#ffffff",
                      fontWeight: 600,
                      fontSize: "13px",
                      cursor: "pointer",
                      textAlign: "left"
                    }}
                  >
                    🚪 Logout
                  </button>
                </div>
              )}
            </div>

            <button
              className="header-action-btn transfer-btn"
              onClick={onDeviceTransfer}
              title="Transfer to New Device"
            >
              <span>📱</span>
              <span className="btn-label">Transfer</span>
            </button>

            <button
              className="header-action-btn share-btn"
              onClick={() => setShowChatShare(true)}
              title="Share the current conversation as a read-only copy"
            >
              <span>📤</span>
              <span className="btn-label">Share Chat</span>
            </button>

            <button className="mobile-theme-btn" onClick={toggleTheme}>
              {darkMode ? "☀️" : "🌙"}
            </button>
          </div>
        </header>

        {isOfflineMode && (
          <div
            className="offline-notice-bar"
            style={{
              background: darkMode ? "#2a2112" : "#fef3c7",
              color: darkMode ? "#fcd34d" : "#92400e",
              borderBottom: darkMode
                ? "1px solid #78350f"
                : "1px solid #f59e0b",
              padding: "8px 16px",
              fontSize: "13px",
              fontWeight: 600,
              display: "flex",
              alignItems: "center",
              gap: "8px"
            }}
          >
            <span>
              📶 Offline / Same-Wi-Fi Dialog — Connected locally without
              internet (messages stay in temporary memory)
            </span>
          </div>
        )}

        {/* SOS alerts */}
        {Object.values(activeSOS).map((sos) => (
          <div className="sos-alert-banner" key={`sos-${sos.user}`}>
            <div className="sos-alert-icon">🚨</div>

            <div className="sos-alert-content">
              <strong>SOS ALERT</strong>
              <span>
                {sos.user === username ? "You activated SOS" : `${sos.user} needs help!`}
              </span>
              <small>🔴 Live location is being shared</small>
            </div>

            <button
              className="sos-map-button"
              onClick={() => openGoogleMaps(sos.latitude, sos.longitude)}
            >
              📍 Open Map
            </button>
          </div>
        ))}

        {/* Messages */}
        <div className="messages" ref={messagesRef}>
          {currentMessages.length === 0 &&
            Object.keys(activeLiveLocations).length === 0 && (
              <div className="empty-chat">
                <div>
                  {chatMode === "private" ? "👤" : chatMode === "group" ? "👥" : "💬"}
                </div>

                <h3>
                  {chatMode === "private"
                    ? `Private chat with ${selectedUser}`
                    : chatMode === "group"
                      ? `Group ${groupId}`
                      : "No messages yet"}
                </h3>

                <p>
                  {chatMode === "private"
                    ? "Send a private message."
                    : chatMode === "group"
                      ? "Start the group conversation."
                      : isOfflineMode
                        ? "Offline / Same-Wi-Fi chat ready — start the conversation!"
                        : "Start the conversation!"}
                </p>
              </div>
            )}

          {currentMessages.map((msg, index) => {
            const mine =
              String(msg.user || "").toLowerCase() ===
              String(username || "").toLowerCase();

            const file = getFileData(msg);

            return (
              <div
                key={msg._id || `${msg.time}-${index}`}
                className={mine ? "message-row mine" : "message-row"}
              >
                {!mine && (
                  <div className="message-avatar">{getAvatar(msg.user)}</div>
                )}

                <div className="message-bubble">
                  {!mine && <div className="message-user">{msg.user}</div>}

                  {file ? (
                    <div
                      className="shared-file-card"
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: "8px",
                        maxWidth: "280px"
                      }}
                    >
                      {file.fileType.startsWith("image/") && (
                        <img
                          src={file.fileData}
                          alt={file.fileName}
                          style={{
                            width: "100%",
                            maxHeight: "220px",
                            objectFit: "cover",
                            borderRadius: "8px"
                          }}
                        />
                      )}

                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "10px",
                          padding: "8px 10px",
                          borderRadius: "8px",
                          background: "rgba(0, 0, 0, 0.22)"
                        }}
                      >
                        <div style={{ overflow: "hidden" }}>
                          <div
                            style={{
                              fontWeight: 600,
                              fontSize: "13px",
                              whiteSpace: "nowrap",
                              overflow: "hidden",
                              textOverflow: "ellipsis"
                            }}
                            title={file.fileName}
                          >
                            {file.fileType.startsWith("image/") ? "🖼️" : "📄"} {file.fileName}
                          </div>
                          {file.fileSize > 0 && (
                            <small style={{ opacity: 0.75, fontSize: "11px" }}>
                              {formatFileSize(file.fileSize)}
                            </small>
                          )}
                        </div>

                        <a
                          href={file.fileData}
                          download={file.fileName}
                          style={{
                            padding: "6px 10px",
                            borderRadius: "6px",
                            background: "#25d366",
                            color: "#ffffff",
                            textDecoration: "none",
                            fontSize: "12px",
                            fontWeight: 700,
                            whiteSpace: "nowrap"
                          }}
                        >
                          ⬇ Save
                        </a>
                      </div>
                    </div>
                  ) : (
                    <div className="message-text">{String(msg.message)}</div>
                  )}

                  <div className="message-meta">
                    <span className="message-time">
                      {formatTime(msg.time || msg.createdAt)}
                    </span>
                    {mine && <span className="message-check">✓✓</span>}
                  </div>
                </div>
              </div>
            );
          })}

          {/* Active live locations */}
          {Object.values(activeLiveLocations).map((location) => {
            const isMine =
              String(location.user || "").toLowerCase() ===
              String(username || "").toLowerCase();
            const hasSOS = Boolean(activeSOS[location.user]);

            return (
              <div
                className={
                  hasSOS
                    ? "live-location-container sos-live-location"
                    : "live-location-container"
                }
                key={`live-${location.user}`}
              >
                <div className="live-location-header">
                  <strong>
                    {hasSOS ? "🚨 SOS LIVE LOCATION" : "🔴 Live Location"}
                  </strong>
                  <span>{isMine ? "You" : location.user}</span>
                </div>

                <div
                  onClick={() =>
                    openGoogleMaps(location.latitude, location.longitude)
                  }
                  title="Open live location in Google Maps"
                  style={{ cursor: "pointer" }}
                >
                  <MapContainer
                    key={`${location.user}-${location.latitude}-${location.longitude}`}
                    center={[location.latitude, location.longitude]}
                    zoom={16}
                    scrollWheelZoom={false}
                    dragging={false}
                    doubleClickZoom={false}
                    touchZoom={false}
                    className="live-location-map"
                    style={{ pointerEvents: "none" }}
                  >
                    <TileLayer
                      attribution="&copy; OpenStreetMap contributors"
                      url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                    />

                    <Marker position={[location.latitude, location.longitude]}>
                      <Popup>
                        {hasSOS ? "🚨 SOS location of " : "🔴 Live location of "}
                        {location.user}
                      </Popup>
                    </Marker>
                  </MapContainer>
                </div>

                <div className="live-location-footer">
                  <span>
                    {hasSOS
                      ? "🚨 SOS is active • Live location sharing"
                      : `🔴 Live (${location.latitude.toFixed(4)}, ${location.longitude.toFixed(4)})`}
                  </span>

                  <button
                    className="google-map-live-button"
                    onClick={() =>
                      openGoogleMaps(location.latitude, location.longitude)
                    }
                  >
                    📍 Open Google Maps
                  </button>

                  {isMine && (
                    <button
                      className="stop-live-location"
                      onClick={hasSOS ? stopSOS : stopLiveLocation}
                    >
                      {hasSOS ? "🛑 Stop SOS" : "Stop Sharing"}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Typing indicator */}
        <div className="typing-area" aria-live="polite">
          {typingUser && <span>{typingUser} is typing...</span>}
        </div>

        {/* Location error */}
        {locationError && (
          <div className="location-error" role="alert">
            📍 {locationError}
            <button onClick={() => setLocationError("")} aria-label="Dismiss error">
              ×
            </button>
          </div>
        )}

        {/* Message input: Emoji 😊, File Attachment 📎, and Live Location 📍 */}
        <div className="input-box" style={{ position: "relative" }}>
          <div ref={emojiPickerRef} style={{ position: "relative", display: "inline-flex" }}>
            <button
              type="button"
              className="input-action-btn"
              title="Emoji"
              onClick={() => setShowEmojiPicker((prev) => !prev)}
            >
              😊
            </button>

            {showEmojiPicker && (
              <div
                style={{
                  position: "absolute",
                  bottom: "calc(100% + 10px)",
                  left: 0,
                  background: darkMode ? "#233138" : "#ffffff",
                  border: darkMode ? "1px solid #3b4a54" : "1px solid #d1d5db",
                  borderRadius: "12px",
                  padding: "10px",
                  display: "grid",
                  gridTemplateColumns: "repeat(6, 1fr)",
                  gap: "6px",
                  width: "min(240px, 82vw)",
                  boxShadow: "0 10px 25px rgba(0, 0, 0, 0.32)",
                  zIndex: 1000
                }}
              >
                {EMOJI_LIST.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => setMessage((prev) => prev + emoji)}
                    style={{
                      background: "transparent",
                      border: "none",
                      borderRadius: "6px",
                      fontSize: "20px",
                      padding: "4px",
                      cursor: "pointer"
                    }}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}
          </div>

          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileSelect}
            style={{ display: "none" }}
          />

          <button
            type="button"
            className="input-action-btn"
            title="Share file (up to 5 MB)"
            onClick={() => fileInputRef.current?.click()}
          >
            📎
          </button>

          <button
            type="button"
            className="input-action-btn"
            title={liveLocationActive ? "Stop live location" : "Share live location"}
            onClick={handleLocationButton}
            disabled={locationLoading || Boolean(activeSOS[username])}
          >
            {locationLoading ? "⏳" : liveLocationActive ? "🔴" : "📍"}
          </button>

          <textarea
            value={message}
            onChange={handleTyping}
            onKeyDown={handleMessageKeyDown}
            placeholder={
              chatMode === "private"
                ? `Message ${selectedUser}...`
                : chatMode === "group"
                  ? `Message group ${groupId}...`
                  : "Type a message..."
            }
            rows="1"
          />

          <button className="send-btn" onClick={sendMessage} title="Send">
            ➤
          </button>
        </div>

        <div className="input-hint">
          Press <b>Enter</b> to send • <b>Shift + Enter</b> for new line
        </div>
      </main>

      {/* Account modal: username editing and account switching */}
      {showAccountModal && (
        <AccountModal
          user={user || { username }}
          username={username}
          onClose={() => setShowAccountModal(false)}
          onUsernameChanged={(updatedUser) => {
            const previousUsername = username;

            if (watchIdRef.current !== null && navigator.geolocation) {
              navigator.geolocation.clearWatch(watchIdRef.current);
              watchIdRef.current = null;
            }
            if (activeSOS[previousUsername]) {
              socket.emit("sos_stop", { user: previousUsername });
            }
            if (activeSOS[previousUsername] || liveLocationActive) {
              socket.emit("live_location_stop", { user: previousUsername });
            }
            setLiveLocationActive(false);
            setActiveSOS((current) => {
              const updated = { ...current };
              delete updated[previousUsername];
              return updated;
            });
            setActiveLiveLocations((current) => {
              const updated = { ...current };
              delete updated[previousUsername];
              return updated;
            });
            const updatedUsername = updatedUser.username;
            const renameMessages = (messages) =>
              messages.map((item) => ({
                ...item,
                ...(item.user === previousUsername ? { user: updatedUsername } : {}),
                ...(item.receiver === previousUsername ? { receiver: updatedUsername } : {})
              }));
            setMessageList((current) => renameMessages(current));
            setPrivateMessages((current) => renameMessages(current));
            setGroupMessages((current) => renameMessages(current));

            if (typeof onUserUpdated === "function") {
              onUserUpdated(updatedUser);
            }
          }}
          onLogout={handleCleanLogout}
        />
      )}

      {showChatShare && (
        <ChatShare
          onClose={() => setShowChatShare(false)}
          chatMode={chatMode}
          selectedUser={selectedUser}
          socket={socket}
        />
      )}
    </div>
  );
}

export default Chat;