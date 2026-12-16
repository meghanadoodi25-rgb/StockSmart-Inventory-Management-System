const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const net = require("node:net");
const { once } = require("node:events");
const mongoose = require("mongoose");
const { MongoMemoryReplSet } = require("mongodb-memory-server-core");
const configuration = require("../config");
const { start } = require("../server");

const settings = {
    NODE_ENV: "production", CLIENT_ORIGINS: "https://app.example.test",
    TRUSTED_PROXIES: "127.0.0.1", JWT_SECRET: randomBytes(48).toString("hex")
};

test("startup rejects unsafe production settings before opening a database", () => {
    const env = { ...settings, MONGO_URI: "mongodb://127.0.0.1:27017/test" };
    assert.equal(configuration(env).port, 5000);
    for (const change of [
        { NODE_ENV: "prod" }, { JWT_SECRET: "" }, { PORT: "0" }, { PORT: "65536" },
        { MONGO_URI: "" }, { MONGO_URI: "invalid" }, { CLIENT_ORIGINS: "" },
        { MONGO_URI: "mongodb://localhost:27017" }, { JWT_SECRET: "a".repeat(32) },
        { TRUSTED_PROXIES: "0.0.0.0/0" }, { MONGO_URI: "mongodb://db.example.test/inventory" }
    ]) assert.throws(() => configuration({ ...env, ...change }));
});

test("production entry point, probes, HTTPS boundary, static routing, outage and drain", async t => {
    // This isolated process never reads a local .env or accepts an external URI.
    const replica = await MongoMemoryReplSet.create({
        binary: { version: "8.2.11" }, replSet: { ip: "127.0.0.1", count: 1 }
    });
    let stop;
    t.after(async () => {
        try { if (stop) await stop(); } finally {
            await mongoose.disconnect();
            await replica.stop();
        }
    });
    const dbName = "startup_test_" + randomBytes(12).toString("hex");
    const uri = replica.getUri(dbName);
    assert.ok(uri.startsWith("mongodb://127.0.0.1:") && uri.includes("/" + dbName + "?"));
    const client = new mongoose.mongo.MongoClient(uri);
    try {
        const db = client.db(dbName);
        await db.collection("users").createIndex({ email: 1 }, { unique: true });
        await db.collection("products").createIndex({ sku: 1 }, { unique: true });
        await db.createCollection("stocktransactions");
    } finally { await client.close(); }
    const socket = net.createServer().listen(0, "127.0.0.1");
    await once(socket, "listening");
    const port = socket.address().port;
    await new Promise(resolve => socket.close(resolve));
    Object.assign(process.env, settings, { MONGO_URI: uri, PORT: String(port) });
    assert.equal(require("../package.json").scripts.start, "node server.js");
    stop = await start();
    const get = (path, secure = false) => fetch("http://127.0.0.1:" + port + path, {
        headers: secure ? { "X-Forwarded-Proto": "https" } : {}
    });
    assert.equal((await get("/health")).status, 200);
    assert.equal((await get("/ready")).status, 200);
    assert.equal((await get("/api/auth/session")).status, 403);
    assert.equal((await get("/api/auth/session", true)).status, 401);
    const page = await get("/inventory", true);
    assert.equal(page.status, 200);
    assert.ok(page.headers.has("strict-transport-security"));
    assert.match(await page.text(), /id="root"/);
    const missing = await get("/api/missing", true);
    assert.equal(missing.status, 404);
    assert.deepEqual(await missing.json(), { error: "Route not found" });
    // Simulate connectivity loss only in this throwaway test process.
    await mongoose.disconnect();
    assert.equal((await get("/health")).status, 200);
    assert.equal((await get("/ready")).status, 503);
    assert.equal((await get("/api/products", true)).status, 503);
    await stop();
    await stop();
    await assert.rejects(get("/health"));
});
