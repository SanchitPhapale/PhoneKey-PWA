const dns = require("node:dns");
dns.setServers(["1.1.1.1", "8.8.8.8"]);

require("dotenv").config();
const Device = require("./models/Device");
const express = require("express");
const crypto = require("node:crypto");
const path = require("node:path");
const mongoose = require("mongoose");
const app = express();
const PORT = process.env.PORT || 3000;

// Connect PhoneKey to MongoDB Atlas
mongoose
  .connect(process.env.MONGODB_URI)
  .then(() => {
    console.log("MongoDB Connected Successfully!");
  })
  .catch((error) => {
    console.error("MongoDB Connection Failed:", error.message);
  });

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

// Block development-only API routes in production.
app.use((req, res, next) => {
  const developmentOnlyPaths = [
    "/api/request",
    "/api/demo-decision",
    "/api/pairing/start",
    "/api/pairing/claim",
    "/api/devices",
  ];

  const isDevelopmentOnlyRoute =
    developmentOnlyPaths.includes(req.path) ||
    req.path.startsWith("/api/devices/");

  if (process.env.NODE_ENV === "production" && isDevelopmentOnlyRoute) {
    return res.status(403).json({
      error: "This development-only endpoint is disabled in production.",
    });
  }

  next();
});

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
    request: unlockRequest,
  });
});

app.post("/api/request", (req, res) => {
  updateExpiry();

  if (unlockRequest?.status === "pending") {
    return res.status(409).json({
      error: "A request is already pending.",
    });
  }

  unlockRequest = {
    id: crypto.randomUUID(),
    status: "pending",
    createdAt: Date.now(),
    expiresAt: Date.now() + 60_000,
  };

  console.log("Demo request created:", unlockRequest.id);

  res.status(201).json({
    message: "Demo request created",
    request: unlockRequest,
  });
});


// DEVELOPMENT-ONLY: Approve or reject a demo request.
app.post("/api/demo-decision", (req, res) => {
  updateExpiry();

  const { requestId, decision } = req.body || {};

  // Validate the request ID.
  if (
    typeof requestId !== "string" ||
   requestId.length > 100 ||
!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)
  ) {
    return res.status(400).json({
      error: "Invalid request ID.",
    });
  }

  // Validate the decision.
  if (!["approved", "rejected"].includes(decision)) {
    return res.status(400).json({
      error: "Decision must be approved or rejected.",
    });
  }

  // Ensure the request exists and is still pending.
  if (
    !unlockRequest ||
    unlockRequest.status !== "pending" ||
    unlockRequest.id !== requestId
  ) {
    return res.status(409).json({
      error: "Request expired, already decided, or invalid.",
    });
  }

  // Record the demo decision.
  unlockRequest.status = decision;
  unlockRequest.decidedAt = Date.now();

  console.log("Demo decision:", {
    requestId: unlockRequest.id,
    decision,
  });

  return res.json({
    status: unlockRequest.status,
    decidedAt: unlockRequest.decidedAt,
    message: "Demo decision recorded. Windows remains locked.",
  });
});

let pendingPairing = null;

// DEVELOPMENT-ONLY: Start a pairing session.
app.post("/api/pairing/start", (req, res) => {
  const now = Date.now();

  if (pendingPairing && now < pendingPairing.expiresAt) {
    return res.status(409).json({
      error: "A pairing session is already active.",
    });
  }

  const code = crypto.randomBytes(5).toString("hex").toUpperCase();

  pendingPairing = {
    id: crypto.randomUUID(),
    code,
    expiresAt: now + 2 * 60 * 1000,
    attempts: 0,
    claimed: false,
  };

  return res.status(201).json({
    message: "Development pairing code created.",
    pairingId: pendingPairing.id,
    code: pendingPairing.code,
    expiresInSeconds: 120,
    mode: "development-only",
  });
});

// DEVELOPMENT-ONLY: Claim a pairing session.
app.post("/api/pairing/claim", async (req, res) => {
  if (!pendingPairing || pendingPairing.claimed) {
    return res.status(404).json({
      error: "No active pairing session.",
    });
  }

  if (Date.now() >= pendingPairing.expiresAt) {
    pendingPairing = null;

    return res.status(410).json({
      error: "Pairing code expired. Start a new session.",
    });
  }

  if (pendingPairing.attempts >= 5) {
    pendingPairing = null;

    return res.status(429).json({
      error: "Too many attempts. Start a new session.",
    });
  }

  const submittedCode =
    typeof req.body?.code === "string"
      ? req.body.code.trim().toUpperCase()
      : "";

  if (submittedCode !== pendingPairing.code) {
    pendingPairing.attempts += 1;

    return res.status(pendingPairing.attempts >= 5 ? 429 : 401).json({
      error:
        pendingPairing.attempts >= 5
          ? "Too many attempts. Start a new session."
          : "Invalid pairing code.",
      attemptsRemaining: 5 - pendingPairing.attempts,
    });
  }

  const pairing = pendingPairing;
  pendingPairing = null;

  try {
    const device = await Device.create({
      deviceName: "PhoneKey Android Device",
      deviceType: "android",
      pairingId: pairing.id,
    });

    console.log("PAIRING DEVICE SAVED:", device._id.toString());

    return res.json({
      message: "Development pairing accepted and device saved.",
      pairingId: device.pairingId,
      deviceId: device._id.toString(),
      mode: "development-only",
    });
  } catch (error) {
    console.error("PAIRING DATABASE ERROR:", error.message);

    return res.status(500).json({
      error: "Could not save paired device.",
    });
  }
});

// Start PhoneKey server AFTER registering all routes.


// DEVELOPMENT-ONLY: Retrieve registered devices.
app.get("/api/devices", async (req, res) => {
  try {
    const devices = await Device.find({})
      .select("deviceName deviceType pairingId createdAt")
      .sort({ createdAt: -1 })
      .lean();

    return res.json({
      count: devices.length,
      devices,
      mode: "development-only",
    });
  } catch (error) {
    console.error("DEVICE LIST ERROR:", error.message);

    return res.status(500).json({
      error: "Could not retrieve registered devices.",
    });
  }
});

// DEVELOPMENT-ONLY: Remove a registered device.
app.delete("/api/devices/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({
        error: "Invalid device ID.",
      });
    }

    const device = await Device.findByIdAndDelete(id);

    if (!device) {
      return res.status(404).json({
        error: "Device not found.",
      });
    }

    return res.json({
      message: "Device removed successfully.",
      deviceId: id,
      mode: "development-only",
    });
  } catch (error) {
    console.error("DEVICE DELETE ERROR:", error.message);

    return res.status(500).json({
      error: "Could not remove device.",
    });
  }
});



app.listen(PORT, "0.0.0.0", () => {
  console.log(`PhoneKey server running on port ${PORT}`);
  console.log("Demo mode only; no Windows authentication.");
});