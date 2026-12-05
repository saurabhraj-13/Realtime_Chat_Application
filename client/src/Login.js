import React, { useState } from "react";
import { API_URL } from "./config";

function Login({ onLogin, onRegister, onForgotPassword }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [offlineName, setOfflineName] = useState("");
  const [showOfflineMode, setShowOfflineMode] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const handleLogin = async (e) => {
    e.preventDefault();
    setError("");

    if (!username.trim()) {
      setError("Please enter your username");
      return;
    }

    if (!password) {
      setError("Please enter your password");
      return;
    }

    setLoading(true);

    try {
      const response = await fetch(`${API_URL}/api/auth/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          username: username.trim(),
          password
        })
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.message || "Invalid username or password");
        return;
      }

      if (!data.token || !data.user) {
        setError("Invalid response from server. Please try again.");
        return;
      }

      localStorage.setItem("token", data.token);
      localStorage.setItem("user", JSON.stringify(data.user));

      onLogin(data.user);
    } catch (err) {
      console.error("Login error:", err);
      setError(
        "Server unreachable or no internet. Use 'Same-Wi-Fi Offline Mode' below."
      );
    } finally {
      setLoading(false);
    }
  };

  const handleOfflineJoin = (e) => {
    e.preventDefault();
    setError("");

    const cleanName = offlineName.trim().toLowerCase();

    if (cleanName.length < 2) {
      setError("Enter a temporary nickname (at least 2 characters)");
      return;
    }

    const offlineUser = {
      id: `offline_${Date.now()}`,
      username: cleanName,
      isOffline: true
    };

    localStorage.setItem("user", JSON.stringify(offlineUser));
    onLogin(offlineUser);
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="chatwave-logo">💬</div>

        <h1 className="auth-title">Welcome to ChatWave</h1>
        <p className="auth-subtitle">
          {showOfflineMode
            ? "Offline Same-Wi-Fi Temporary Chat"
            : "Login to your account"}
        </p>

        {!showOfflineMode ? (
          <form className="auth-form" onSubmit={handleLogin}>
            <input
              className="auth-input"
              type="text"
              placeholder="Username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              required
            />

            <div style={{ position: "relative", width: "100%" }}>
              <input
                className="auth-input"
                style={{ paddingRight: "48px" }}
                type={showPassword ? "text" : "password"}
                placeholder="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />

              <button
                type="button"
                onClick={() => setShowPassword((previous) => !previous)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                style={{
                  position: "absolute",
                  right: "10px",
                  top: "50%",
                  transform: "translateY(-50%)",
                  border: "none",
                  background: "transparent",
                  cursor: "pointer",
                  fontSize: "18px"
                }}
              >
                {showPassword ? "🙈" : "👁️"}
              </button>
            </div>

            <div style={{ textAlign: "right", marginTop: "-8px" }}>
              <button
                type="button"
                className="auth-link"
                onClick={onForgotPassword}
              >
                Forgot Password?
              </button>
            </div>

            {error && <p className="auth-error">{error}</p>}

            <button className="auth-button" type="submit" disabled={loading}>
              {loading ? "Logging in..." : "Login"}
            </button>
          </form>
        ) : (
          <form className="auth-form" onSubmit={handleOfflineJoin}>
            <input
              className="auth-input"
              type="text"
              placeholder="Enter your temporary name (e.g. rahul)"
              value={offlineName}
              onChange={(e) => setOfflineName(e.target.value)}
              required
            />

            {error && <p className="auth-error">{error}</p>}

            <button className="auth-button" type="submit">
              Join Wi-Fi Chat (No Internet)
            </button>
          </form>
        )}

        <div style={{ marginTop: "14px", textAlign: "center" }}>
          <button
            type="button"
            className="auth-link"
            onClick={() => {
              setError("");
              setShowOfflineMode((prev) => !prev);
            }}
          >
            {showOfflineMode
              ? "← Back to Online Account Login"
              : "📶 Offline / Same-Wi-Fi Mode (No Internet)"}
          </button>
        </div>

        {!showOfflineMode && (
          <div className="auth-footer">
            <span>Don't have an account?</span>
            <button
              type="button"
              className="auth-link"
              onClick={onRegister}
            >
              Create Account
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export default Login;