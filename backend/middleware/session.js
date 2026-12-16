const { createHmac, randomBytes, timingSafeEqual } = require("node:crypto");
const jwt = require("jsonwebtoken");

const lifetime = 3600;
const issuer = "stocksmart";
const audience = "stocksmart-browser";

function cookieSettings(production) {
    const prefix = production ? "__Host-" : "";
    return {
        session: prefix + "stocksmart_session",
        guest: prefix + "stocksmart_guest",
        options: {
            httpOnly: true, secure: production,
            sameSite: production ? "strict" : "lax", path: "/"
        }
    };
}

// Only our unescaped base64url/JWT cookie values are expected. Fail closed on
// duplicate names instead of guessing which path/domain sent a credential.
function cookie(req, name) {
    const entries = (req.get("cookie") || "").split(";").map(s => s.trim())
        .filter(s => s.startsWith(name + "="));
    return entries.length === 1 ? entries[0].slice(name.length + 1) : "";
}

function proof(purpose, value) {
    return createHmac("sha256", process.env.JWT_SECRET)
        .update("stocksmart-csrf:" + purpose + ":" + value).digest("base64url");
}

function checkProof(req, res, next, purpose, value) {
    const given = Buffer.from(req.get("X-CSRF-Token") || "");
    const expected = Buffer.from(proof(purpose, value));
    if (!value || given.length !== expected.length || !timingSafeEqual(given, expected)) {
        return res.status(403).json({ code: "CSRF", error: "Session changed. Refresh and try again." });
    }
    next();
}

function guestToken(req, res) {
    const { guest, options } = req.app.locals.cookies;
    const nonce = randomBytes(32).toString("base64url");
    res.cookie(guest, nonce, { ...options, maxAge: 10 * 60 * 1000 });
    res.json({ csrfToken: proof("guest", nonce) });
}

function verifyGuest(req, res, next) {
    checkProof(req, res, next, "guest", cookie(req, req.app.locals.cookies.guest));
}

function sessionInfo(user, token, expiresAt) {
    const { _id, name, email, role } = user;
    return { user: { _id, name, email, role }, expiresAt, csrfToken: proof("session", token) };
}

function startSession(req, res, user) {
    const { session, guest, options } = req.app.locals.cookies;
    const token = jwt.sign({ sv: user.sessionVersion ?? 0 }, process.env.JWT_SECRET, {
        subject: String(user._id), jwtid: randomBytes(24).toString("base64url"),
        algorithm: "HS256", expiresIn: lifetime, issuer, audience
    });
    res.clearCookie(guest, options);
    res.cookie(session, token, { ...options, maxAge: lifetime * 1000 });
    res.json(sessionInfo(user, token, jwt.decode(token).exp * 1000));
}

function readSession(req) {
    const token = cookie(req, req.app.locals.cookies.session);
    if (!token) return null;
    try {
        const claims = jwt.verify(token, process.env.JWT_SECRET, {
            algorithms: ["HS256"], issuer, audience, maxAge: lifetime
        });
        if (!claims.jti || !claims.exp || !Number.isSafeInteger(claims.sv)) return null;
        return { token, claims };
    } catch {
        return null;
    }
}

module.exports = { cookieSettings, guestToken, verifyGuest, checkProof, sessionInfo, startSession, readSession };
