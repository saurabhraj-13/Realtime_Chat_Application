import React, { useState } from "react";
import { API_URL } from "./config";

function Register({ onBackToLogin }) {
  const [form, setForm] = useState({
    username: "",
    password: ""
  });

  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [checkingUsername, setCheckingUsername] = useState(false);
  const [usernameStatus, setUsernameStatus] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [suggestions, setSuggestions] = useState([]);

  const updateField = (event) => {
    const { name, value } = event.target;

    setForm((previous) => ({
      ...previous,
      [name]: value
    }));

    setError("");
    setMessage("");

    if (name === "username") {
      setUsernameStatus("");
      setSuggestions([]);
    }
  };

  const checkUsername = async () => {
    const username = form.username.trim();

    if (!username) return;

    if (username.length < 3) {
      setUsernameStatus("Username must be at least 3 characters");
      return;
    }

    setCheckingUsername(true);
    setUsernameStatus("");
    setSuggestions([]);

    try {
      const response = await fetch(
        `${API_URL}/api/auth/check-username/${encodeURIComponent(username)}`
      );

      const data = await response.json();

      if (response.ok && data.available === true) {
        setUsernameStatus("✓ Username is available");
        setSuggestions([]);
      } else if (response.ok && data.available === false) {
        setUsernameStatus("Username already exists");
        setSuggestions(Array.isArray(data.suggestions) ? data.suggestions : []);
      } else {
        setUsernameStatus("");
      }
    } catch (err) {
      console.error("Username check error:", err);
      setUsernameStatus("");
    } finally {
      setCheckingUsername(false);
    }
  };

  const handleRegister = async (event) => {
    event.preventDefault();
    setError("");
    setMessage("");

    const username = form.username.trim();
    const password = form.password;

    if (!username || !password) {
      setError("Please fill in all fields.");
      return;
    }

    if (username.length < 3) {
      setError("Username must be at least 3 characters.");
      return;
    }

    if (password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    setLoading(true);

    try {
      const response = await fetch(`${API_URL}/api/auth/register`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          username,
          password
        })
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.message || "Registration failed.");
        return;
      }

      setMessage("✓ Registration successful! Please login.");
      setForm({ username: "", password: "" });
      setUsernameStatus("");

      setTimeout(() => {
        onBackToLogin();
      }, 1200);
    } catch (err) {
      console.error("Registration error:", err);
      setError("Unable to connect to ChatWave server.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-card register-card">
        <div className="chatwave-logo">💬</div>

        <h1 className="auth-title">Create Account</h1>
        <p className="auth-subtitle">Join ChatWave and start chatting</p>

        <form onSubmit={handleRegister} className="auth-form">
          <input
            className="auth-input"
            type="text"
            name="username"
            placeholder="Choose a username"
            value={form.username}
            onChange={updateField}
            onBlur={checkUsername}
            autoComplete="username"
            required
          />

          {checkingUsername && (
            <p
              style={{
                marginTop: "-8px",
                marginBottom: "8px",
                fontSize: "13px",
                color: "#667781"
              }}
            >
              Checking username...
            </p>
          )}

          {usernameStatus && (
            <p
              style={{
                marginTop: "-8px",
                marginBottom: "8px",
                fontSize: "13px",
                color: usernameStatus.startsWith("✓") ? "#16a34a" : "#dc2626"
              }}
            >
              {usernameStatus}
            </p>
          )}

          {suggestions.length > 0 && (
            <div className="username-warning">
              <p>Try one of these usernames:</p>
              <div className="suggestion-list">
                {suggestions.map((suggestion) => (
                  <button
                    key={suggestion}
                    type="button"
                    className="suggestion-button"
                    onClick={() => {
                      setForm((previous) => ({
                        ...previous,
                        username: suggestion
                      }));
                      setUsernameStatus("✓ Username selected");
                      setSuggestions([]);
                      setError("");
                    }}
                  >
                    @{suggestion}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div
            className="password-wrapper"
            style={{ position: "relative", width: "100%" }}
          >
            <input
              className="auth-input"
              style={{ paddingRight: "50px" }}
              type={showPassword ? "text" : "password"}
              name="password"
              placeholder="Create a password"
              value={form.password}
              onChange={updateField}
              autoComplete="new-password"
              required
            />

            <button
              type="button"
              onClick={() => setShowPassword((previous) => !previous)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              style={{
                position: "absolute",
                right: "10px",
                top: "7px",
                width: "40px",
                height: "40px",
                border: "none",
                background: "transparent",
                cursor: "pointer",
                fontSize: "18px",
                color: "#667781"
              }}
            >
              {showPassword ? "🙈" : "👁️"}
            </button>
          </div>

          {error && <p className="auth-error">{error}</p>}
          {message && <p className="auth-success">{message}</p>}

          <button type="submit" className="auth-button" disabled={loading}>
            {loading ? "Creating Account..." : "Create Account"}
          </button>
        </form>

        <button
          type="button"
          className="auth-link"
          onClick={onBackToLogin}
        >
          ← Back to Login
        </button>
      </div>
    </div>
  );
}

export default Register;