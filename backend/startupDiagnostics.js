// Only exact application literals may pass through. Driver messages, stack
// traces and topology addresses can contain secrets and must never be logged.
const known = new Set([
    "Invalid NODE_ENV", "Invalid PORT", "Missing or short JWT_SECRET",
    "Use a random production JWT_SECRET", "Missing MONGO_URI", "Invalid MONGO_URI",
    "Production MONGO_URI must specify a database", "Use verified TLS for production MongoDB",
    "Missing CLIENT_ORIGINS", "Missing TRUSTED_PROXIES for TLS termination",
    "Invalid TRUSTED_PROXIES address or subnet", "Set CLIENT_ORIGINS for production",
    "Invalid CLIENT_ORIGINS entry", "Use exact frontend origins without paths and HTTPS in production",
    "Render Free requires a single matching public web service origin",
    "Build frontend/dist before production startup", "A transaction-capable MongoDB deployment is required",
    "Missing required unique index users.email", "Missing required unique index products.sku",
    "Transaction index unavailable"
]);

const hints = new Map([
    [13, "Permission denied. Check database scope and readWrite role."],
    [18, "Authentication failed. Check username, password encoding and authSource."],
    [26, "Collection missing. Verify database name and staging provisioning."],
    [8000, "Atlas rejected the operation. Check authentication and cluster access."],
    ["EADDRINUSE", "Port already in use."], ["EACCES", "Permission denied."],
    ["ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR", "TLS handshake rejected. Check Atlas IP access and cluster status."],
    ["CERT_HAS_EXPIRED", "TLS certificate expired."],
    ["ERR_TLS_CERT_ALTNAME_INVALID", "TLS certificate hostname mismatch."],
    ["UNABLE_TO_VERIFY_LEAF_SIGNATURE", "Unable to verify TLS certificate chain."],
    ["UNABLE_TO_GET_ISSUER_CERT_LOCALLY", "Untrusted TLS certificate issuer."],
    ["SELF_SIGNED_CERT_IN_CHAIN", "Untrusted TLS certificate chain."]
]);
for (const code of ["ENOTFOUND", "ENODATA", "EAI_AGAIN", "ESERVFAIL", "ETIMEOUT", "EREFUSED"]) {
    hints.set(code, "DNS lookup failed. Check Atlas SRV hostname and DNS.");
}
for (const code of ["ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "EHOSTUNREACH", "ENETUNREACH"]) {
    hints.set(code, "Network connection failed. Check Atlas IP access and outbound connectivity.");
}

class StartupFailure extends Error {}

function describe(error) {
    if (known.has(error?.message)) return error.message;
    const details = new Set();
    const seen = new Set();
    function visit(e) {
        if (!e || typeof e !== "object" || seen.has(e)) return;
        seen.add(e);
        if (hints.has(e.code) || Number.isSafeInteger(e.code)) {
            const auth = e.code === 8000 && /bad auth|authentication failed/i.test(e.message || "");
            details.add(e.code + " " + (hints.get(auth ? 18 : e.code) || "MongoDB command failed."));
        }
        visit(e.cause);
        visit(e.reason);
        if (e.servers instanceof Map) for (const server of e.servers.values()) visit(server?.error);
        if (Array.isArray(e.errors)) e.errors.forEach(visit);
    }
    visit(error);
    const name = ["MongoServerError", "MongoNetworkError", "MongoNetworkTimeoutError",
        "MongoServerSelectionError", "MongooseServerSelectionError", "MongoParseError",
        "MongoInvalidArgumentError", "MongooseError", "TypeError", "RangeError"].includes(error?.name)
        ? error.name : "Error";
    return name + " — " + ([...details].join(" | ") || "No recognized error code.");
}

async function checked(stage, operation) {
    try {
        return await operation();
    } catch (error) {
        if (error instanceof StartupFailure) throw error;
        throw new StartupFailure("[" + stage + "] " + describe(error));
    }
}

module.exports = { checked };
