const cors = require("cors");
const helmet = require("helmet");
const { isIP } = require("node:net");
const { cookieSettings } = require("./session");

// Only Render Free public ingress excludes private-network callers. Revisit
// before changing plans. Neither Host nor a header proves provenance alone.
function renderFreeIngress(app, env) {
    const host = env.RENDER_EXTERNAL_HOSTNAME;
    if (env.NODE_ENV !== "production" || env.RENDER !== "true" ||
        env.RENDER_SERVICE_TYPE !== "web" || !/^[a-z0-9-]+\.onrender\.com$/.test(host) ||
        env.CLIENT_ORIGINS !== "https://" + host) {
        throw Error("Render Free requires a single matching public web service origin");
    }
    app.set("trust proxy", (_address, hop) => hop === 0);
    app.use((req, res, next) => {
        const headers = req.headers;
        const ip = headers["cf-connecting-ip"];
        const proto = headers["x-forwarded-proto"];
        for (const key of Object.keys(headers)) {
            if (key === "forwarded" || key.startsWith("x-forwarded-") ||
                key === "x-real-ip" || key === "cf-connecting-ip") delete headers[key];
        }
        // Internal probes need no identity. Never pass an exception to an API.
        if (["GET", "HEAD"].includes(req.method) && ["/health", "/ready"].includes(req.path)) return next();
        if (headers.host !== host || proto !== "https" || !ip || ip.includes("%") || !isIP(ip)) {
            return res.status(403).json({ error: "Invalid public ingress" });
        }
        // Only this normalized single address reaches Express and express-rate-limit.
        headers["x-forwarded-for"] = ip;
        headers["x-forwarded-proto"] = "https";
        next();
    });
}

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
    if (env.TRUSTED_PROXIES === "render-free-public") renderFreeIngress(app, env);
    else if (env.TRUSTED_PROXIES?.trim()) app.set("trust proxy", env.TRUSTED_PROXIES.trim());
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
