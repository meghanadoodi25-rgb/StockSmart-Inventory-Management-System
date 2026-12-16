// Real MongoDB + HTTP tests. Never import server.js, load dotenv or accept a database URI.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID, randomBytes } = require("node:crypto");
const { once } = require("node:events");
const express = require("express");
const mongoose = require("mongoose");
const { MongoMemoryReplSet } = require("mongodb-memory-server-core");
const Product = require("../models/Product");
const Transaction = require("../models/StockTransaction");
const User = require("../models/User");
const { headersFor, loginSession } = require("./sessionClient");

let replica, server, base, admin, staff, other;
const dbName = "stocksmart_test_" + randomBytes(10).toString("hex");

async function call(path, actor, body, method = "POST") {
    const headers = await headersFor(base, path, actor, method);
    const response = await fetch(base + path, { method, headers, body: JSON.stringify(body) });
    const data = await response.json();
    return { status: response.status, data: path === "/auth/login" ? loginSession(response, data) : data };
}

async function login(role) {
    const email = randomUUID() + "@example.test";
    const password = randomBytes(24).toString("hex");
    const user = await User.create({ name: role + "-" + randomUUID(), email, password, role, status: "Active" });
    const login = await call("/auth/login", null, { email, password });
    assert.equal(login.status, 200);
    assert.equal(login.data.user._id, user.id);
    assert.ok(login.data.cookie);
    return login.data;
}

before(async () => {
    process.env.JWT_SECRET = randomBytes(48).toString("hex");
    assert.equal(mongoose.connection.readyState, 0);
    replica = await MongoMemoryReplSet.create({
        binary: { version: "8.2.11" },
        replSet: { count: 1, ip: "127.0.0.1", storageEngine: "wiredTiger" }
    });
    const uri = replica.getUri(dbName);
    assert.ok(uri.startsWith("mongodb://127.0.0.1:") && uri.includes("/" + dbName + "?"));
    await mongoose.connect(uri, { monitorCommands: true });
    assert.equal(mongoose.connection.name, dbName);
    assert.ok((await mongoose.connection.db.admin().command({ hello: 1 })).setName);
    await Promise.all([Product.init(), Transaction.init(), User.init()]);
    const app = express();
    require("../middleware/security")(app, {});
    app.use("/api/auth", require("../routes/authRoutes"));
    app.use("/api/products", require("../routes/productRoutes"));
    app.use("/api/dashboard", require("../routes/dashboardRoutes"));
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    base = "http://127.0.0.1:" + server.address().port + "/api";
    admin = await login("Admin");
    other = await login("Admin");
    staff = await login("Staff");
});

after(async () => {
    server?.close();
    server?.closeAllConnections();
    try { await mongoose.disconnect(); } finally { await replica?.stop(); }
});

async function product(stockQuantity) {
    const response = await call("/products", admin, {
        name: "Integration test", category: "Test", sku: randomUUID(), price: 10,
        minimumStockLevel: 0, stockQuantity, supplierName: "Test"
    });
    assert.equal(response.status, 201);
    return response.data._id;
}
const movement = quantity => ({ quantity, operationId: randomUUID(), reason: "Integration check" });
const move = (id, direction, body, actor = admin) =>
    call("/products/" + id + "/stock-" + direction, actor, body);

async function verify(id, balance, count) {
    const current = await Product.findById(id).lean();
    assert.equal(current.stockQuantity, balance);
    const history = await Transaction.find({ productId: id }).lean();
    assert.equal(history.length, count);
    assert.equal(new Set(history.map(row => row.operationId)).size, count);
    for (const row of history) {
        assert.ok(row.updatedStock >= 0);
        assert.equal(row.updatedStock, row.previousStock + (row.type === "IN" ? row.quantity : -row.quantity));
        const actor = [admin, other].find(a => a.user._id === String(row.performedBy));
        assert.ok(actor);
        assert.equal(row.performedByName, actor.user.name);
    }
    return { current, history };
}

test("product CRUD, unique SKUs and dashboard analytics agree on real MongoDB", async () => {
    const summary = () => call("/dashboard/summary", staff, undefined, "GET");
    const empty = await summary();
    assert.equal(empty.status, 200);
    assert.equal(empty.data.totalProducts, 0);
    assert.deepEqual(empty.data.categories, []);
    const id = await product(3);
    const zero = await product(0);
    const url = "/products/" + id;
    const { data: original } = await call(url, admin, undefined, "GET");
    const { name, sku, category, supplierName } = original;
    assert.equal((await call("/products", admin, {
        name, sku, category, supplierName, price: 1, stockQuantity: 0, minimumStockLevel: 1
    })).status, 409);
    assert.equal((await call(url, admin, { price: 10.25, minimumStockLevel: 4 }, "PUT")).status, 200);
    assert.equal((await move(id, "in", movement(3))).status, 201);
    assert.equal((await move(id, "out", movement(2))).status, 201);
    const { data } = await summary();
    assert.equal(data.totalProducts, 2);
    assert.equal(data.totalStockQuantity, 4);
    assert.equal(data.totalInventoryValue, 41);
    assert.equal(data.lowStockCount, 2);
    assert.equal(data.outOfStockCount, 1);
    assert.equal(data.categories[0].totalInventoryValue, 41);
    assert.equal(data.topProducts[0]._id, id);
    assert.equal(data.recentTransactions.length, 2);
    // Both time-ordered queries should avoid blocking sorts.
    for (const filter of [{}, { productId: new mongoose.Types.ObjectId(id) }]) {
        const explain = await Transaction.find(filter).sort({ timestamp: -1, _id: -1 })
            .limit(10).explain("executionStats");
        const plan = JSON.stringify(explain.queryPlanner.winningPlan);
        assert.ok(plan.includes("IXSCAN") && !plan.includes('"stage":"SORT"'));
    }
    assert.deepEqual(data.stockSummary, { IN: { count: 1, quantity: 3 }, OUT: { count: 1, quantity: 2 } });
    assert.equal((await call("/products/low-stock", staff, undefined, "GET")).data.length, 2);
    assert.equal((await call("/products/" + zero, admin, undefined, "DELETE")).status, 200);
    assert.equal((await call("/products/" + zero, staff, undefined, "GET")).status, 404);
    assert.equal((await summary()).data.totalProducts, 1);
});

test("1. simultaneous and later Stock IN replays commit exactly once", async () => {
    const id = await product(10);
    const body = movement(4);
    const results = await Promise.all(Array.from({ length: 6 }, () => move(id, "in", body)));
    assert.deepEqual(results.map(r => r.status).sort(), [200, 200, 200, 200, 200, 201]);
    const retry = await move(id, "in", body);
    assert.equal(retry.status, 200);
    assert.ok(results.every(r => r.data._id === retry.data._id));
    assert.equal((await move(id, "in", { ...body, quantity: 2 })).status, 409);
    assert.equal((await move(id, "in", body, other)).status, 409);
    const { history } = await verify(id, 14, 1);
    assert.equal(history[0].operationId, body.operationId);
});

test("2. competing withdrawals never overdraw or create phantom history", async () => {
    const id = await product(10);
    const results = await Promise.all(Array.from({ length: 8 }, () => move(id, "out", movement(3))));
    assert.deepEqual(results.map(r => r.status).sort(), [201, 201, 201, 409, 409, 409, 409, 409]);
    const { history } = await verify(id, 1, 3);
    assert.deepEqual(history.map(r => r.updatedStock).sort(), [1, 4, 7]);
});

test("3. concurrent metadata edits preserve movements and reject stale absolute stock", async () => {
    const id = await product(10);
    const edit = body => call("/products/" + id, admin, body, "PUT");
    const results = await Promise.all([
        move(id, "in", movement(8)), edit({ price: 24.75 }), move(id, "out", movement(5)),
        edit({ category: "Updated" }), edit({ price: 0, stockQuantity: 10 })
    ]);
    assert.deepEqual(results.map(r => r.status), [201, 200, 201, 200, 400]);
    const { current } = await verify(id, 13, 2);
    assert.equal(current.price, 24.75);
    assert.equal(current.category, "Updated");
});

test("4. both movement APIs reject invalid quantities without writes", async () => {
    const id = await product(10);
    for (const direction of ["in", "out"]) {
        for (const quantity of [0, -1, 0.5, "1", null, undefined, true, {}, 1000000001]) {
            assert.equal((await move(id, direction, movement(quantity))).status, 400);
        }
    }
    await verify(id, 10, 0);
});

test("5. authenticated actor is recorded for both directions and cannot be spoofed", async () => {
    const id = await product(7);
    for (const field of ["performedBy", "performedByName"]) {
        assert.equal((await move(id, "in", { ...movement(1), [field]: other.user._id })).status, 400);
    }
    assert.equal((await move(id, "in", movement(1), admin)).status, 201);
    assert.equal((await move(id, "out", movement(2), other)).status, 201);
    const { history } = await verify(id, 6, 2);
    const response = await call("/products/stock-transactions?productId=" + id, staff, undefined, "GET");
    assert.equal(response.status, 200);
    assert.equal(response.data.length, 2);
    for (const row of history) {
        const actor = row.type === "IN" ? admin : other;
        assert.equal(String(row.performedBy), actor.user._id);
        assert.equal(response.data.find(t => t._id === String(row._id)).performedByName, actor.user.name);
    }
});

test("6. Staff can read but cannot change inventory or edit products", async () => {
    const id = await product(10);
    const url = "/products/" + id;
    assert.equal((await call(url, staff, undefined, "GET")).status, 200);
    for (const direction of ["in", "out"]) {
        assert.equal((await move(id, direction, movement(1), staff)).status, 403);
    }
    assert.equal((await call(url, staff, { stockQuantity: 5 }, "PUT")).status, 403);
    assert.equal((await call(url, staff, { price: 15 }, "PUT")).status, 403);
    assert.equal((await call(url, staff, undefined, "DELETE")).status, 403);
    assert.equal((await call("/products", staff, {})).status, 403);
    await verify(id, 10, 0);
});

test("7. a database-rejected history insert rolls back the preceding stock update", async () => {
    const id = await product(10);
    const body = movement(4);
    // This validator exists only on the freshly started test replica set. Reject
    // one operation at the database layer after the product update has executed.
    assert.equal(mongoose.connection.name, dbName);
    const configure = validator => mongoose.connection.db.command({
        collMod: Transaction.collection.name, validator, validationAction: "error"
    });
    await configure({ operationId: { $ne: body.operationId } });
    // A generic 500 alone would not prove the update ran before the failure.
    // Retain just the balance and error code, never raw driver events.
    const client = mongoose.connection.getClient();
    const steps = [];
    function observe({ commandName, reply }) {
        if (commandName === "findAndModify") steps.push(reply.value?.stockQuantity);
        if (commandName === "insert") steps.push(reply.writeErrors?.[0]?.code);
    }
    client.on("commandSucceeded", observe);
    try {
        const failed = await move(id, "out", body);
        assert.equal(failed.status, 500);
        assert.deepEqual(steps, [10, 121]); // MongoDB DocumentValidationFailure
        await verify(id, 10, 0);
    } finally {
        client.off("commandSucceeded", observe);
        await configure({});
    }
    assert.equal((await move(id, "out", body)).status, 201);
    assert.equal((await move(id, "out", body)).status, 200);
    await verify(id, 6, 1);
});
