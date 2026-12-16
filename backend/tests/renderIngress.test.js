const { test } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const http = require("node:http");
const express = require("express");
const configure = require("../middleware/security");
const configuration = require("../config");
// The guest CSRF middleware signs proofs even for missing cookies.
process.env.JWT_SECRET = require("node:crypto").randomBytes(32).toString("hex");

const host = "staging-test.onrender.com";
const env = {
    NODE_ENV: "production", RENDER: "true", RENDER_SERVICE_TYPE: "web",
    RENDER_EXTERNAL_HOSTNAME: host, CLIENT_ORIGINS: "https://" + host,
    TRUSTED_PROXIES: "render-free-public"
};
const edge = { host, "cf-connecting-ip": "192.0.2.8", "x-forwarded-proto": "https" };

async function fixture(t, settings = env) {
    const app = express();
    configure(app, settings);
    app.get(["/health", "/ready"], (_, res) => res.sendStatus(200));
    app.get("/identity", (req, res) => res.json({ ip: req.ip, secure: req.secure, host: req.hostname }));
    app.use("/api/auth", require("../routes/authRoutes"));
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => server.close());
    return (path, headers, method = "GET") => new Promise((resolve, reject) => {
        http.request({ hostname: "127.0.0.1", port: server.address().port, path, method, headers }, res => {
            let body = "";
            res.on("data", chunk => { body += chunk; });
            res.on("end", () => resolve({ status: res.statusCode, body }));
        }).on("error", reject).end();
    });
}

test("Render mode requires explicit production web service and matching origin", () => {
    configuration({ ...env, MONGO_URI: "mongodb://localhost/test",
        JWT_SECRET: require("node:crypto").randomBytes(32).toString("hex") });
    for (const change of [{ RENDER: "" }, { RENDER_SERVICE_TYPE: "worker" },
        { CLIENT_ORIGINS: "https://other.example" }, { NODE_ENV: "development" }]) {
        assert.throws(() => configure(express(), { ...env, ...change }));
    }
});

test("Render normalizes provenance for Express and rejects ambiguous ingress", async t => {
    const request = await fixture(t);
    for (const ip of ["192.0.2.18", "2001:db8::1"]) {
        const response = await request("/identity", { ...edge, "cf-connecting-ip": ip,
            "x-forwarded-for": "192.0.2.3, 192.0.2.4", forwarded: "for=192.0.2.5",
            "x-forwarded-host": "other.example", "x-real-ip": "192.0.2.6" });
        assert.deepEqual(JSON.parse(response.body), { ip, secure: true, host });
    }
    for (const invalid of [{ host: "other.example" }, { "cf-connecting-ip": "" },
        { "cf-connecting-ip": "invalid" }, { "cf-connecting-ip": ["192.0.2.1", "192.0.2.2"] },
        { "x-forwarded-proto": "http" }, { "x-forwarded-proto": "https, http" }]) {
        assert.equal((await request("/identity", { ...edge, ...invalid })).status, 403);
    }
    assert.equal((await request("/api/auth/session", {})).status, 403);
    for (const path of ["/health", "/ready"]) assert.equal((await request(path, {})).status, 200);
});

test("changing caller forwarding headers cannot reset either auth limiter", async t => {
    const request = await fixture(t);
    for (const path of ["/api/auth/login", "/api/auth/register"]) {
        // No guest CSRF proof, so the requests never reach the database.
        for (let i = 1; i <= 6; i++) {
            const response = await request(path, { ...edge, "x-forwarded-for": "192.0.2." + i }, "POST");
            assert.equal(response.status, i === 6 ? 429 : 403);
        }
        assert.equal((await request(path, { ...edge, "cf-connecting-ip": "192.0.2.33" }, "POST")).status, 403);
    }
});

test("direct development ignores all proxy claims", async t => {
    const request = await fixture(t, { NODE_ENV: "development" });
    const response = await request("/identity", { ...edge, "x-forwarded-for": "192.0.2.1" });
    assert.deepEqual(JSON.parse(response.body), { ip: "127.0.0.1", secure: false, host });
});
