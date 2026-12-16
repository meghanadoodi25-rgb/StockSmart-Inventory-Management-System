// Only the loopback replica created here can be used. No .env or server.js.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes, randomUUID } = require("node:crypto");
const { once } = require("node:events");
const express = require("express");
const mongoose = require("mongoose");
const jwt = require("jsonwebtoken");
const { MongoMemoryReplSet } = require("mongodb-memory-server-core");
const User = require("../models/User");
const { guestHeaders, loginSession } = require("./sessionClient");
const configureSecurity = require("../middleware/security");

let replica, server, base, credentials, administrator;
const origin = "http://localhost:5173";
const dbName = "sessions_test_" + randomBytes(12).toString("hex");
const credentialsFor = () => ({
    email: randomUUID() + "@example.test", password: randomBytes(24).toString("hex")
});

function appFor(env) {
    const app = express();
    configureSecurity(app, env);
    app.use("/api/auth", require("../routes/authRoutes"));
    app.use("/api/users", require("../routes/userRoutes"));
    app.use("/api/products", require("../routes/productRoutes"));
    app.use("/api/dashboard", require("../routes/dashboardRoutes"));
    return app;
}

before(async () => {
    process.env.JWT_SECRET = randomBytes(48).toString("hex");
    assert.equal(mongoose.connection.readyState, 0);
    replica = await MongoMemoryReplSet.create({ binary: { version: "8.2.11" }, replSet: { count: 1, ip: "127.0.0.1" } });
    const uri = replica.getUri(dbName);
    assert.ok(uri.startsWith("mongodb://127.0.0.1:") && uri.includes("/" + dbName + "?"));
    await mongoose.connect(uri);
    assert.equal(mongoose.connection.name, dbName);
    await User.init();
    credentials = credentialsFor();
    administrator = await User.create({ ...credentials, name: "Test Admin", role: "Admin", status: "Active" });
    server = appFor({}).listen(0, "127.0.0.1");
    await once(server, "listening");
    base = "http://127.0.0.1:" + server.address().port + "/api";
});

after(async () => {
    server?.close();
    server?.closeAllConnections();
    try { await mongoose.disconnect(); } finally { await replica?.stop(); }
});

async function post(path, body, headers) {
    return fetch(base + path, {
        method: "POST", headers: { Origin: origin, "Content-Type": "application/json", ...headers },
        body: JSON.stringify(body)
    });
}

async function login(account = credentials) {
    const response = await post("/auth/login", account, await guestHeaders(base));
    assert.equal(response.status, 200);
    const header = response.headers.getSetCookie().find(v => v.startsWith("stocksmart_session="));
    assert.ok(header.includes("HttpOnly") && header.includes("SameSite=Lax"));
    assert.ok(header.includes("Max-Age=3600") && !header.includes("Secure") && !header.includes("Domain="));
    const result = await response.json();
    assert.deepEqual(Object.keys(result).sort(), ["csrfToken", "expiresAt", "user"]);
    assert.ok(!("password" in result.user));
    return loginSession(response, result);
}

const headers = actor => ({ Cookie: actor.cookie, "X-CSRF-Token": actor.csrfToken });
const get = (actor, path = "/auth/session") => fetch(base + path, { headers: { Cookie: actor.cookie } });

test("production cookies are Secure, HttpOnly, host-only and Strict", async t => {
    const prod = appFor({ NODE_ENV: "production", CLIENT_ORIGINS: "https://app.example.test" })
        .listen(0, "127.0.0.1");
    t.after(() => { prod.close(); prod.closeAllConnections(); });
    await once(prod, "listening");
    const url = "http://127.0.0.1:" + prod.address().port + "/api/auth/";
    const guest = await fetch(url + "csrf");
    const cookie = guest.headers.getSetCookie()[0];
    assert.ok(cookie.startsWith("__Host-stocksmart_guest="));
    const response = await fetch(url + "login", {
        method: "POST", body: JSON.stringify(credentials),
        headers: { Cookie: cookie.split(";")[0], "Content-Type": "application/json",
            "X-CSRF-Token": (await guest.json()).csrfToken, Origin: "https://app.example.test" }
    });
    assert.equal(response.status, 200);
    const auth = response.headers.getSetCookie().find(v => v.startsWith("__Host-stocksmart_session="));
    for (const value of [cookie, auth]) {
        assert.ok(value.includes("HttpOnly") && value.includes("Secure") && value.includes("SameSite=Strict"));
        assert.ok(value.includes("Path=/") && !value.includes("Domain="));
    }
});

test("credentialed CORS permits only trusted origins and guest writes require CSRF", async () => {
    const response = await fetch(base + "/products", { method: "OPTIONS",
        headers: { Origin: origin, "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Content-Type,X-CSRF-Token" } });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get("access-control-allow-origin"), origin);
    assert.equal(response.headers.get("access-control-allow-credentials"), "true");
    assert.match(response.headers.get("access-control-allow-headers"), /X-CSRF-Token/i);
    const guest = await guestHeaders(base);
    const cross = await post("/auth/login", credentials, { ...guest, Origin: "https://untrusted.invalid" });
    assert.equal(cross.status, 403);
    assert.ok(!cross.headers.has("access-control-allow-origin"));
    for (const path of ["/auth/login", "/auth/register"]) {
        assert.equal((await post(path, credentials, {})).status, 403);
        assert.equal((await post(path, credentials, { ...guest, "X-CSRF-Token": "invalid" })).status, 403);
    }
});

test("session restore, CSRF binding, logout and persistent all-session revocation", async () => {
    const first = await login();
    const second = await login();
    assert.ok(first.cookie !== second.cookie && first.csrfToken !== second.csrfToken);
    const restored = await get(first);
    assert.equal(restored.status, 200);
    assert.equal(restored.headers.get("cache-control"), "no-store");
    const data = await restored.json();
    assert.ok(data.csrfToken === first.csrfToken && !data.token);
    assert.equal(data.user._id, administrator.id);
    for (const path of ["/auth/logout", "/products", "/users/" + administrator.id + "/suspend"]) {
        for (const proof of ["", second.csrfToken]) {
            const r = await post(path, {}, { Cookie: first.cookie, "X-CSRF-Token": proof });
            assert.equal(r.status, 403);
            assert.equal((await r.json()).code, "CSRF");
        }
    }
    const out = await post("/auth/logout", {}, headers(first));
    assert.equal(out.status, 204);
    assert.ok(out.headers.getSetCookie().some(v => v.startsWith("stocksmart_session=;") && v.includes("1970")));
    assert.equal((await get(first)).status, 401);
    assert.equal((await get(second, "/users")).status, 401);
    assert.equal((await User.findById(administrator.id)).sessionVersion, 1);
    const fresh = await login();
    assert.equal((await get(fresh, "/users")).status, 200);
    assert.equal((await post("/auth/logout", {}, headers(first))).status, 401);
    assert.equal((await get(fresh)).status, 200);
});

test("expired, malformed and bearer-only credentials are denied", async () => {
    const current = await login();
    const token = current.cookie.split("=")[1];
    const claims = jwt.verify(token, process.env.JWT_SECRET);
    const expired = jwt.sign({ ...claims, iat: claims.iat - 7200, exp: claims.exp - 7200 },
        process.env.JWT_SECRET, { algorithm: "HS256" });
    for (const value of [expired, "invalid"]) {
        assert.equal((await get({ cookie: "stocksmart_session=" + value })).status, 401);
    }
    const bearer = await fetch(base + "/auth/session", { headers: { Authorization: "Bearer " + token } });
    assert.equal(bearer.status, 401);
});

test("suspension immediately blocks all protected routers and reactivation requires new login", async () => {
    const admin = await login();
    const account = credentialsFor();
    const user = await User.create({ ...account, name: "Test Staff", role: "Staff", status: "Active" });
    const staff = await login(account);
    const action = verb => post("/users/" + user.id + "/" + verb, {}, headers(admin));
    assert.equal((await get(staff, "/users")).status, 403);
    assert.equal((await action("suspend")).status, 200);
    for (const path of ["/auth/session", "/users", "/dashboard/summary", "/products", "/products/stock-transactions"]) {
        assert.equal((await get(staff, path)).status, 401);
    }
    assert.equal((await action("reactivate")).status, 200);
    assert.equal((await get(staff)).status, 401);
    assert.equal((await get(await login(account))).status, 200);
});
