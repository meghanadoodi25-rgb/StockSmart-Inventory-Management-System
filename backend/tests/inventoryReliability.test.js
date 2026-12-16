// Isolated tests only. Do not import server.js, read dotenv, or connect to a database.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { Types } = require("mongoose");
const Product = require("../models/Product");
const StockTransaction = require("../models/StockTransaction");
const inventory = require("../controllers/inventoryController");
const changeStock = require("../services/stockService");
const { MAX_STOCK, productError, movementError } = require("../../shared/inventory.mjs");

test("product validation, edit protection and price precision", () => {
    const fields = {
        name: "A", sku: "A-1", category: "C", price: 9.99, stockQuantity: 0,
        minimumStockLevel: 1, supplierName: "S"
    };
    assert.equal(productError(fields), null);
    assert.equal(productError({ price: 0 }, true), null);
    assert.ok(productError({ stockQuantity: 1 }, true));
    for (const invalid of [
        { name: " " }, { category: "x".repeat(81) }, { supplierName: null },
        { sku: "a/b" }, { sku: "a".repeat(65) }, { price: 0.001 }, { price: Infinity },
        { price: -1 }, { price: "12" }, { minimumStockLevel: 0.5 }, { stockQuantity: -1 },
        { stockQuantity: MAX_STOCK + 1 }, { $set: {} }, { name: { $ne: "" } }
    ]) assert.ok(productError({ ...fields, ...invalid }));
});

test("movement validation rejects missing IDs, actor injection and unsafe values", () => {
    const input = { quantity: 1, reason: "a", operationId: randomUUID() };
    assert.equal(movementError(input), null);
    for (const quantity of [0, -1, 0.5, "1", NaN, Infinity, MAX_STOCK + 1]) {
        assert.ok(movementError({ ...input, quantity }));
    }
    for (const field of [
        { operationId: undefined }, { operationId: "bad" }, { performedBy: "x" },
        { performedByName: "x" }, { reason: " " }, { reason: "a".repeat(501) }, { type: "IN" }
    ]) assert.ok(movementError({ ...input, ...field }));
});

function request() {
    return {
        productId: new Types.ObjectId().toString(), operationId: randomUUID(),
        type: "OUT", quantity: 1, reason: "test", performedBy: new Types.ObjectId(), performedByName: "A"
    };
}

// Test double at the storage boundary. Assert session propagation and simulate
// a commit-time duplicate by making both callers work on their own snapshots.
function storage(t, initial) {
    const store = { stock: initial, records: new Map(), fail: false };
    // Mongoose clones plain objects in query options. A driver session is a
    // class instance, and its identity must be preserved across both writes.
    class Session {
        constructor() { this.stock = store.stock; }
    }
    t.mock.method(Product.db, "transaction", async (work, options) => {
        assert.equal(options.writeConcern.w, "majority");
        const session = new Session();
        const result = await work(session);
        if (session.record) {
            const id = String(session.record._id);
            if (store.records.has(id)) throw Object.assign(new Error("duplicate"), { code: 11000 });
            store.records.set(id, session.record);
            store.stock = session.stock;
        }
        return result;
    });
    t.mock.method(StockTransaction.collection, "findOne", async filter =>
        store.records.get(String(filter._id)) || null);
    t.mock.method(Product.collection, "findOneAndUpdate", async (filter, update, { session }) => {
        assert.ok(session instanceof Session);
        const previous = session.stock;
        const bounds = filter.stockQuantity;
        if (previous < bounds.$gte || previous > bounds.$lte) return null;
        session.stock += update.$inc.stockQuantity;
        return { _id: filter._id, stockQuantity: previous };
    });
    t.mock.method(Product.collection, "findOne", async filter => ({ _id: filter._id }));
    t.mock.method(StockTransaction.collection, "insertOne", async (doc, { session }) => {
        assert.ok(session instanceof Session);
        if (store.fail) throw new Error("history write failed");
        session.record = doc;
        return { insertedId: doc._id };
    });
    return store;
}

test("concurrent duplicate and later retries return one result, even after depletion", async t => {
    const store = storage(t, 1);
    const op = request();
    const results = await Promise.all([changeStock(op), changeStock(op)]);
    assert.deepEqual(results.map(r => r.replayed).sort(), [false, true]);
    assert.equal(store.stock, 0);
    assert.equal(store.records.size, 1);
    const replay = await changeStock(op);
    assert.equal(replay.replayed, true);
    assert.equal(replay.transaction.previousStock, 1);
    assert.equal(replay.transaction.updatedStock, 0);
    for (const diff of [{ type: "IN" }, { quantity: 2 }, { reason: "other" },
        { productId: request().productId }, { performedBy: new Types.ObjectId() }]) {
        assert.ok((await changeStock({ ...op, ...diff })).conflict);
    }
    assert.ok((await changeStock({ ...op, operationId: randomUUID() })).conflict);
    assert.equal(store.records.size, 1);
});

test("failed history write propagates, retry succeeds and administrator comes from req.user", async t => {
    const store = storage(t, MAX_STOCK - 1);
    const op = request();
    const req = { params: { id: op.productId }, user: { _id: op.performedBy, name: op.performedByName },
        body: { quantity: 1, reason: op.reason, operationId: op.operationId } };
    const res = { status(n) { this.code = n; return this; }, json(data) { this.data = data; } };
    store.fail = true;
    await assert.rejects(inventory.stockIn(req, res), /history write failed/);
    assert.equal(store.stock, MAX_STOCK - 1);
    assert.equal(store.records.size, 0);
    store.fail = false;
    await inventory.stockIn(req, res);
    assert.equal(res.code, 201);
    assert.equal(store.stock, MAX_STOCK);
    assert.ok(res.data.performedBy.equals(req.user._id));
    assert.equal(res.data.performedByName, req.user.name);
    await inventory.stockIn(req, res);
    assert.equal(res.code, 200);
    req.body.operationId = randomUUID();
    await inventory.stockIn(req, res);
    assert.equal(res.code, 409);
    assert.equal(store.records.size, 1);
});
