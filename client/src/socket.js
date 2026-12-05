import { io } from "socket.io-client";
import { API_URL } from "./config";

const socket = io(API_URL, {
  autoConnect: true,
  transports: ["websocket", "polling"]
});

socket.on("connect", () => {
  console.log("Connected to ChatWave server:", API_URL, socket.id);
});

socket.on("connect_error", (error) => {
  console.error("Socket connection error:", error.message);
});

export default socket;