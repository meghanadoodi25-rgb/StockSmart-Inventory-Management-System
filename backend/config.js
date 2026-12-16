const { isIP } = require("node:net");
const { mongo } = require("mongoose");

function configuration(env) {
    const mode = env.NODE_ENV ?? "development";
    if (!["development", "test", "production"].includes(mode)) throw Error("Invalid NODE_ENV");
    const production = mode === "production";
    const port = env.PORT ?? "5000";
    if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535) throw Error("Invalid PORT");
    if ((env.JWT_SECRET || "").trim().length < 32) throw Error("Missing or short JWT_SECRET");
    if (!env.MONGO_URI) throw Error("Missing MONGO_URI");
    let options;
    try {
        // Parse without connecting. Never propagate a driver's URI error to logs.
        options = new mongo.MongoClient(env.MONGO_URI).options;
    } catch {
        throw Error("Invalid MONGO_URI");
    }
    if (production) {
        if (!/^mongodb(?:\+srv)?:\/\/[^/?#]+\/[^/?#\s]+(?:\?|$)/.test(env.MONGO_URI)) {
            throw Error("Production MONGO_URI must specify a database");
        }
        if (new Set(env.JWT_SECRET.trim()).size < 8) throw Error("Use a random production JWT_SECRET");
        if (!env.CLIENT_ORIGINS?.trim()) throw Error("Missing CLIENT_ORIGINS");
        if (!env.TRUSTED_PROXIES?.trim()) throw Error("Missing TRUSTED_PROXIES for TLS termination");
        for (const entry of env.TRUSTED_PROXIES === "render-free-public" ? [] : env.TRUSTED_PROXIES.split(",")) {
            const [addr, bits, ...extra] = entry.trim().split("/");
            const family = isIP(addr);
            if (!family || extra.length || (bits !== undefined &&
                (!/^[1-9]\d*$/.test(bits) || Number(bits) > (family === 4 ? 32 : 128)))) {
                throw Error("Invalid TRUSTED_PROXIES address or subnet");
            }
        }
        const local = options.hosts.length > 0 &&
            options.hosts.every(h => ["127.0.0.1", "::1", "localhost"].includes(h.host));
        if ((!local && !options.tls) || options.tlsInsecure || options.tlsAllowInvalidHostnames ||
            options.tlsAllowInvalidCertificates || options.rejectUnauthorized === false) {
            throw Error("Use verified TLS for production MongoDB");
        }
    }
    return { production, port: Number(port) };
}

module.exports = configuration;
