const mongoose = require("mongoose");
const { once } = require("node:events");
const configuration = require("./config");
const createApp = require("./app");
const { checked } = require("./startupDiagnostics");

async function verifyDatabase() {
    const db = mongoose.connection.db;
    const hello = await checked("MongoDB hello", () => db.admin().command({ hello: 1 }));
    if ((!hello.setName && hello.msg !== "isdbgrid") || !hello.logicalSessionTimeoutMinutes) {
        throw Error("A transaction-capable MongoDB deployment is required");
    }
    // Production startup verifies indexes without creating or synchronizing them.
    for (const [collection, key] of [["users", "email"], ["products", "sku"]]) {
        const indexes = await checked("listIndexes " + collection, () => db.collection(collection).listIndexes().toArray());
        if (!indexes.some(i => i.unique && !i.sparse && !i.partialFilterExpression &&
            i.key[key] === 1 && Object.keys(i.key).length === 1)) {
            throw Error("Missing required unique index " + collection + "." + key);
        }
    }
    const indexes = await checked("listIndexes stocktransactions", () => db.collection("stocktransactions").listIndexes().toArray());
    if (!indexes.some(i => i.key._id === 1)) throw Error("Transaction index unavailable");
}

async function start() {
    // Hosting supplies production secrets directly. Local startup keeps the existing .env.
    if (process.env.NODE_ENV !== "production") {
        require("dotenv").config({ path: require("node:path").join(__dirname, ".env"), quiet: true });
    }
    const { port, production } = await checked("configuration", () => configuration(process.env));
    let draining = false;
    let listening = false;
    const available = () => !draining && mongoose.connection.readyState === 1;
    async function ready() {
        if (!available()) return false;
        try {
            await mongoose.connection.db.command({ ping: 1 }, { timeoutMS: 2000 });
            return available();
        } catch {
            return false;
        }
    }
    const app = await checked("Render ingress, CORS and frontend", () => createApp(process.env, { available, ready }));
    mongoose.connection.on("error", () => console.error("Database connection error"));
    mongoose.connection.on("disconnected", () => {
        if (listening && !draining) console.warn("Database disconnected. Waiting for reconnection.");
    });
    mongoose.connection.on("reconnected", () => console.log("Database connection restored"));
    await checked("MongoDB connection", () => mongoose.connect(process.env.MONGO_URI, {
        autoIndex: !production, autoCreate: !production,
        serverSelectionTimeoutMS: 8000, bufferCommands: false
    }));
    await checked("model initialization", () => Promise.all(Object.values(mongoose.models).map(model => model.init())));
    if (production) await checked("database prerequisites", verifyDatabase);

    const server = await checked("HTTP listener", async () => {
        const listener = app.listen(port, production ? "0.0.0.0" : "127.0.0.1");
        await once(listener, "listening");
        return listener;
    });
    listening = true;
    console.log("StockSmart listening on port", port);
    async function shutdown() {
        if (draining) return;
        draining = true;
        const deadline = setTimeout(() => {
            console.error("Shutdown deadline reached");
            server.closeAllConnections();
            process.exit(1);
        }, 25000);
        deadline.unref();
        try {
            await new Promise((resolve, reject) => server.close(err => err ? reject(err) : resolve()));
            await mongoose.disconnect();
            console.log("StockSmart shutdown complete");
        } catch {
            console.error("Shutdown failed");
            process.exitCode = 1;
        }
    }
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
    return shutdown;
}

if (require.main === module) {
    checked("initialization", start).catch(async error => {
        console.error("Startup failed. " + error.message);
        process.exitCode = 1;
        await mongoose.disconnect().catch(() => {});
    });
}
module.exports = { start, verifyDatabase };
