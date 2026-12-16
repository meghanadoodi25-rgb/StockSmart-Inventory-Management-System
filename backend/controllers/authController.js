const bcrypt = require("bcryptjs");
const { startSession } = require("../middleware/session");
const User = require("../models/User");
const { randomBytes } = require("node:crypto");

// Unknown accounts also pay the normal bcrypt verification cost.
const dummyHash = bcrypt.hashSync(randomBytes(32).toString("hex"), 12);
const registrationMessage = "Request received. New Staff accounts are pending administrator approval. Contact your administrator for access.";
const loginError = "Sign-in failed. Check your credentials or contact your administrator about access.";

function validCredentials(body) {
    const { email, password } = body || {};
    return typeof email === "string" && Boolean(email.trim()) && email.trim().length <= 254 &&
        typeof password === "string" && Boolean(password.trim()) && Buffer.byteLength(password) <= 72;
}

function validateCredentials(req, res, next) {
    if (!validCredentials(req.body)) {
        return res.status(400).json({ error: "Provide an email and a password of at most 72 bytes" });
    }
    next();
}

async function register(req, res) {
    const { name, email, password } = req.body;
    if (typeof name !== "string" || Object.keys(req.body).some(k => !["name", "email", "password"].includes(k))) {
        return res.status(400).json({ error: "Registration accepts only name, email and password" });
    }
    try {
        await User.create({ name, email, password, role: "Staff", status: "Pending" });
    } catch (error) {
        // A duplicate must not reveal membership or reset an existing account.
        if (error.code !== 11000) throw error;
    }
    res.status(202).json({ message: registrationMessage });
}

async function login(req, res) {
    if (!validCredentials(req.body)) {
        return res.status(401).json({ error: loginError });
    }
    const { email, password } = req.body;
    const user = await User.findOne({ email: email.trim().toLowerCase() }).select("+password").lean();
    const valid = await bcrypt.compare(password, user?.password || dummyHash);
    if (!valid || !user || User.accountStatus(user) !== "Active") {
        return res.status(401).json({ error: loginError });
    }
    startSession(req, res, user);
}

async function logout(req, res) {
    // Compare-and-increment protects a newer session from an older logout race.
    const filter = { _id: req.user._id, sessionVersion: req.user.sessionVersion ?? { $exists: false } };
    await User.updateOne(filter, { $inc: { sessionVersion: 1 } }, { writeConcern: { w: "majority" } });
    const { session, options } = req.app.locals.cookies;
    res.clearCookie(session, options);
    res.status(204).end();
}

module.exports = { validateCredentials, register, login, logout };
