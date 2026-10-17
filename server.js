
const express = require("express");
const crypto = require("node:crypto");
const path = require("node:path");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: "10kb" }));

app.use((req, res, next) => {
  const origin = req.get("Origin");

  if (origin === "https://phonekey-pwa.onrender.com") {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  }

  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }

  next();
});

app.use(express.static(path.join(__dirname, "public")));

let unlockRequest = null;

function updateExpiry() {
  if (
    unlockRequest &&
    unlockRequest.status === "pending" &&
    Date.now() >= unlockRequest.expiresAt
  ) {
    unlockRequest.status = "expired";
  }
}

app.get("/api/status", (req, res) => {
  updateExpiry();

  res.json({
    application: "PhoneKey",
    mode: "development-demo",
    status: unlockRequest?.status || "idle",
    request: unlockRequest
  });
});

app.post("/api/request", (req, res) => {
  updateExpiry();

  if (unlockRequest?.status === "pending") {
    return res.status(409).json({
      error: "A request is already pending."
    });
  }

  unlockRequest = {
    id: crypto.randomUUID(),
    status: "pending",
    createdAt: Date.now(),
    expiresAt: Date.now() + 60_000
  };

  console.log("Demo request created:", unlockRequest.id);

  res.status(201).json({
    message: "Demo request created",
    request: unlockRequest
  });
});

app.post("/api/demo-decision", (req, res) => {
  updateExpiry();

  const { requestId, decision } = req.body || {};

  if (
    !unlockRequest ||
    unlockRequest.status !== "pending" ||
    unlockRequest.id !== requestId
  ) {
    return res.status(409).json({
      error: "Request expired or invalid."
    });
  }

  if (!["approved", "rejected"].includes(decision)) {
    return res.status(400).json({
      error: "Invalid decision."
    });
  }

  unlockRequest.status = decision;

  console.log("Demo decision:", decision);

  res.json({
    status: unlockRequest.status,
    message: "Demo decision recorded. Windows remains locked."
  });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`PhoneKey server running on port ${PORT}`);
  console.log("Demo mode only; no Windows authentication.");
});
