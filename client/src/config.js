const hostname = window.location.hostname;

const isLocalNetwork =
  hostname === "localhost" ||
  hostname === "127.0.0.1" ||
  hostname.startsWith("192.168.") ||
  hostname.startsWith("10.") ||
  hostname.startsWith("172.");

export const API_URL =
  process.env.REACT_APP_API_URL ||
  (isLocalNetwork
    ? `http://${hostname}:5000`
    : "https://realtime-chat-application-2-3aeu.onrender.com");