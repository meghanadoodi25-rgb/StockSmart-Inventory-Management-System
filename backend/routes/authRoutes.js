const express = require("express");
const { rateLimit } = require("express-rate-limit");
const auth = require("../controllers/authController");
const { authenticate } = require("../middleware/auth");
const { guestToken, verifyGuest } = require("../middleware/session");
const router = express.Router();

const parse = express.json({ limit: "8kb" });
const loginLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    skipSuccessfulRequests: true,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many failed sign-in attempts. Try again in 15 minutes." }
});
const registerLimit = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: 5,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    message: { error: "Too many registration attempts. Try again in an hour." }
});

router.get("/csrf", guestToken);
router.post("/register", registerLimit, verifyGuest, parse, auth.validateCredentials, auth.register);
router.post("/login", loginLimit, verifyGuest, parse, auth.login);
router.get("/session", authenticate, (req, res) => res.json(req.sessionInfo));
router.post("/logout", authenticate, auth.logout);

router.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.name === "ValidationError") {
        return res.status(400).json({ error: "Use a name of 1–100 characters, valid email and password of at least 12 characters" });
    }
    if ([400, 413, 415].includes(err.status)) {
        return res.status(err.status).json({ error: "Invalid or oversized JSON request" });
    }
    res.status(500).json({ error: "Authentication request failed" });
});

module.exports = router;
