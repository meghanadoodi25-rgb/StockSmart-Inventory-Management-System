const { test } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const { randomBytes } = require("node:crypto");
const { MongoMemoryReplSet } = require("mongodb-memory-server-core");
const { atlasUri, prepare, firstAdmin } = require("../scripts/prepareStaging");

test("setup refuses other hosts and databases before any write", async () => {
    for (const host of ["localhost", "prod.example.mongodb.net", "stocksmart-staging.a.mongodb.net/other",
        "stocksmart-staging.a.mongodb.net?tls=false"]) assert.throws(() => atlasUri(host));
    assert.match(atlasUri("stocksmart-staging.example.mongodb.net"), /\/stocksmart_staging\?/);
    await assert.rejects(prepare({ databaseName: "other" }, false), /Unexpected database/);
    await assert.rejects(firstAdmin({ db: { databaseName: "other" } }), /Unexpected database/);
});

test("isolated setup creates and verifies indexes twice and never replaces the owner", async t => {
    const rs = await MongoMemoryReplSet.create({ binary: { version: "8.2.11" },
        replSet: { count: 1, ip: "127.0.0.1" } });
    const conn = mongoose.createConnection();
    t.after(async () => { try { await conn.close(); } finally { await rs.stop(); } });
    const uri = rs.getUri("stocksmart_staging");
    assert.ok(uri.startsWith("mongodb://127.0.0.1:"));
    await conn.openUri(uri, { autoIndex: false, autoCreate: false });
    await assert.rejects(prepare(conn.db, true));
    await prepare(conn.db, false);
    await prepare(conn.db, false);
    await prepare(conn.db, true);
    const password = randomBytes(24).toString("hex");
    await firstAdmin(conn, password);
    await assert.rejects(firstAdmin(conn, password), /already present/);
    const users = conn.db.collection("users");
    assert.equal(await users.countDocuments(), 1);
    const owner = await users.findOne({ role: "Admin", status: "Active" });
    assert.ok(await bcrypt.compare(password, owner.password));
});
