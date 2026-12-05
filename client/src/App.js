import React, { useEffect, useState } from "react";
import Chat from "./Chat";
import Login from "./Login";
import Register from "./Register";
import ForgotPassword from "./ForgotPassword";
import DeviceTransfer from "./DeviceTransfer";
import ChatShare from "./ChatShare";
import socket from "./socket";
import "./App.css";

function getInitialQuickChatId() {
  try {
    const params = new URLSearchParams(window.location.search);
    const id = (params.get("quickchat") || "").trim();
    if (/^[a-f0-9]{64}$/i.test(id)) {
      return id.toLowerCase();
    }
  } catch (error) {
    console.error("Unable to read quickchat parameter:", error);
  }
  return "";
}

function loadSavedUser() {
  try {
    const token = localStorage.getItem("token");
    const savedUser = localStorage.getItem("user");

    if (!savedUser) {
      return null;
    }

    const parsedUser = JSON.parse(savedUser);

    if (!parsedUser || !parsedUser.username) {
      return null;
    }

    if (!token && !parsedUser.isOffline) {
      return null;
    }

    return parsedUser;
  } catch (error) {
    console.error("Unable to restore saved user:", error);
    return null;
  }
}

function App() {
  const [user, setUser] = useState(loadSavedUser);
  const [page, setPage] = useState("login");
  const [showTransfer, setShowTransfer] = useState(false);
  const [pendingQuickChatId, setPendingQuickChatId] = useState(
    getInitialQuickChatId
  );
  const [guestName, setGuestName] = useState("");
  const [guestError, setGuestError] = useState("");

  useEffect(() => {
    if (pendingQuickChatId && window.location.search.includes("quickchat=")) {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, [pendingQuickChatId]);

  const handleLogin = (userData) => {
    if (!userData || !userData.username) {
      console.error("Login did not return a valid user.");
      return;
    }

    setUser(userData);
    localStorage.setItem("user", JSON.stringify(userData));
    setPage("chat");
  };

  const handleUserUpdated = (updatedUser) => {
    setUser(updatedUser);
    localStorage.setItem("user", JSON.stringify(updatedUser));
  };

  const handleLogout = () => {
    setUser(null);
    setPage("login");
    setShowTransfer(false);
    setPendingQuickChatId("");

    localStorage.removeItem("token");
    localStorage.removeItem("user");
  };

  const handleQuickChatGuestJoin = (e) => {
    e.preventDefault();
    setGuestError("");

    const cleanName = guestName.trim().toLowerCase();
    if (cleanName.length < 2) {
      setGuestError("Please enter a name (at least 2 characters).");
      return;
    }

    const offlineUser = {
      id: `offline_${Date.now()}`,
      username: cleanName,
      isOffline: true
    };

    handleLogin(offlineUser);
  };

  if (user) {
    return (
      <>
        <Chat
          username={user.username}
          user={user}
          onLogout={handleLogout}
          onUserUpdated={handleUserUpdated}
          onDeviceTransfer={() => setShowTransfer(true)}
        />

        {showTransfer && (
          <DeviceTransfer
            onClose={() => setShowTransfer(false)}
            onLogin={handleLogin}
          />
        )}

        {pendingQuickChatId && (
          <ChatShare
            socket={socket}
            initialSessionId={pendingQuickChatId}
            onClose={() => setPendingQuickChatId("")}
          />
        )}
      </>
    );
  }

  if (pendingQuickChatId && page === "login") {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <div className="chatwave-logo">📶</div>
          <h1 className="auth-title">Join Wi-Fi Quick Chat</h1>
          <p className="auth-subtitle">
            Enter a temporary display name to join the offline chat room
          </p>

          <form className="auth-form" onSubmit={handleQuickChatGuestJoin}>
            <input
              className="auth-input"
              type="text"
              placeholder="Your name (e.g. rahul)"
              value={guestName}
              onChange={(e) => setGuestName(e.target.value)}
              autoFocus
              required
            />

            {guestError && <p className="auth-error">{guestError}</p>}

            <button className="auth-button" type="submit">
              Join Temporary Chat
            </button>
          </form>

          <div className="auth-footer">
            <button
              type="button"
              className="auth-link"
              onClick={() => setPendingQuickChatId("")}
            >
              ← Go to Normal Login instead
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (page === "register") {
    return <Register onBackToLogin={() => setPage("login")} />;
  }

  if (page === "forgot") {
    return <ForgotPassword onBackToLogin={() => setPage("login")} />;
  }

  return (
    <Login
      onLogin={handleLogin}
      onRegister={() => setPage("register")}
      onForgotPassword={() => setPage("forgot")}
    />
  );
}

export default App;