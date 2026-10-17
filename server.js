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

app.post("/api/demo-decision", (req, res) => {
  updateExpiry();

  const { requestId, decision } = req.body || {};

  if (
    !unlockRequest ||
    unlockRequest.status !== "pending" ||
    unlockRequest.id !== requestId
  ) {
    return res.status(409).json({
      error: "Request expired or invalid.",
    });
  }

  if (!["approved", "rejected"].includes(decision)) {
    return res.status(400).json({
      error: "Invalid decision.",
    });
  }

  unlockRequest.status = decision;

  console.log("Demo decision:", decision);

  res.json({
    status: unlockRequest.status,
    message: "Demo decision recorded. Windows remains locked.",
  });
});

app.listen(PORT, "0.0.0.0", () => {
  /*
   * DEVELOPMENT-ONLY pairing prototype.
   * Do not deploy this endpoint as production authentication.
   */
  let pendingPairing = null;

  app.post("/api/pairing/start", (req, res) => {
    const now = Date.now();

    // Prevent repeatedly replacing an active pairing code.
    if (pendingPairing && now < pendingPairing.expiresAt) {
      console.log("PAIRING START BLOCKED:", {
        expiresAt: pendingPairing?.expiresAt,
        now,
        claimed: pendingPairing?.claimed,
      });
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

    res.status(201).json({
      message: "Development pairing code created.",
      pairingId: pendingPairing.id,
      code: pendingPairing.code,
      expiresInSeconds: 120,
      mode: "development-only",
    });
  });

  app.post("/api/pairing/claim", (req, res) => {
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

    pendingPairing.claimed = true;

    console.log("PAIRING CLAIMED:", pendingPairing.id);

    res.json({
      message: "Development pairing code accepted.",
      pairingId: pendingPairing.id,
      mode: "development-only",
    });

    // The code must not be reused.
    pendingPairing = null;
  });

  console.log(`PhoneKey server running on port ${PORT}`);
  console.log("Demo mode only; no Windows authentication.");
});
