const cors = require("cors");
const helmet = require("helmet");
const { cookieSettings } = require("./session");

function configureSecurity(app, env = process.env) {
    const production = env.NODE_ENV === "production";
    app.locals.cookies = cookieSettings(production);
    const defaults = production ? "" : "http://localhost:5173,http://127.0.0.1:5173";
    const configured = env.CLIENT_ORIGINS?.trim() || defaults;
    const origins = new Set(configured.split(",").map(value => value.trim()).filter(Boolean));
    if (!origins.size) throw new Error("Set CLIENT_ORIGINS for production");
    for (const origin of origins) {
        let url;
        try {
            url = new URL(origin);
        } catch {
            throw new Error("Invalid CLIENT_ORIGINS entry");
        }
        if (url.origin !== origin || origin.includes("*") ||
            !(url.protocol === "https:" || (!production && url.protocol === "http:"))) {
            throw new Error("Use exact frontend origins without paths and HTTPS in production");
        }
    }

    // Only trust explicitly configured proxies for client IP and protocol.
    if (env.TRUSTED_PROXIES?.trim()) app.set("trust proxy", env.TRUSTED_PROXIES.trim());
    app.use(helmet(production ? {} : {
        strictTransportSecurity: false,
        contentSecurityPolicy: { directives: { "upgrade-insecure-requests": null } }
    }));
    app.use((req, res, next) => {
        res.vary("Origin");
        res.set("Cache-Control", "no-store");
        const origin = req.get("Origin");
        // CLI and server-to-server callers normally omit Origin. JWT checks still apply.
        if (origin !== undefined && !origins.has(origin)) {
            return res.status(403).json({ error: "Origin not allowed" });
        }
        next();
    });
    app.use(cors({
        origin: [...origins],
        methods: ["GET", "HEAD", "POST", "PUT", "DELETE"],
        credentials: true,
        allowedHeaders: ["X-CSRF-Token", "Content-Type"]
    }));
}

module.exports = configureSecurity;
