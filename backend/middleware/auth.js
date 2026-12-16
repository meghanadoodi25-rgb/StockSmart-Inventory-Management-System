const { readSession, checkProof, sessionInfo } = require("./session");
const mongoose = require("mongoose");
const User = require("../models/User");

async function authenticate(req, res, next) {
    const reject = () => res.status(401).json({ error: "Sign in to continue." });
    const session = readSession(req);
    if (!session) return reject();
    const { claims, token } = session;
    if (!mongoose.isObjectIdOrHexString(claims.sub)) return reject();
    // Apply role changes and account deletion immediately.
    req.user = await User.findById(claims.sub).select("name email role status sessionVersion").lean();
    if (!req.user || User.accountStatus(req.user) !== "Active" ||
        claims.sv !== (req.user.sessionVersion ?? 0)) return reject();
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
        return checkProof(req, res, next, "session", token);
    }
    req.sessionInfo = sessionInfo(req.user, token, claims.exp * 1000);
    next();
}

function authorize(...roles) {
    return (req, res, next) => {
        if (!roles.includes(req.user.role)) return res.status(403).json({ error: "Access denied" });
        next();
    };
}

module.exports = { authenticate, authorize };
