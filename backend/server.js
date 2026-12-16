const mongoose = require("mongoose");
const { once } = require("node:events");
const configuration = require("./config");
const createApp = require("./app");

async function verifyDatabase() {
    const db = mongoose.connection.db;
    const hello = await db.admin().command({ hello: 1 });
    if ((!hello.setName && hello.msg !== "isdbgrid") || !hello.logicalSessionTimeoutMinutes) {
        throw Error("A transaction-capable MongoDB deployment is required");
    }
    // Production startup verifies indexes without creating or synchronizing them.
    for (const [collection, key] of [["users", "email"], ["products", "sku"]]) {
        const indexes = await db.collection(collection).listIndexes().toArray();
        if (!indexes.some(i => i.unique && !i.sparse && !i.partialFilterExpression &&
            i.key[key] === 1 && Object.keys(i.key).length === 1)) {
            throw Error("Required unique index unavailable");
        }
    }
    const indexes = await db.collection("stocktransactions").listIndexes().toArray();
    if (!indexes.some(i => i.key._id === 1)) throw Error("Transaction index unavailable");
}

async function start() {
    // Hosting supplies production secrets directly. Local startup keeps the existing .env.
    if (process.env.NODE_ENV !== "production") {
        require("dotenv").config({ path: require("node:path").join(__dirname, ".env"), quiet: true });
    }
    const { port, production } = configuration(process.env);
    let draining = false;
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
    const app = createApp(process.env, { available, ready });
    mongoose.connection.on("error", () => console.error("Database connection error"));
    mongoose.connection.on("disconnected", () => {
        if (!draining) console.warn("Database disconnected. Waiting for reconnection.");
    });
    mongoose.connection.on("reconnected", () => console.log("Database connection restored"));
    await mongoose.connect(process.env.MONGO_URI, {
        autoIndex: !production, autoCreate: !production,
        serverSelectionTimeoutMS: 8000, bufferCommands: false
    });
    await Promise.all(Object.values(mongoose.models).map(model => model.init()));
    if (production) await verifyDatabase();

    const server = app.listen(port, production ? "0.0.0.0" : "127.0.0.1");
    await once(server, "listening");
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
    start().catch(async () => {
        console.error("Startup failed. Check environment, frontend build, port and database readiness.");
        process.exitCode = 1;
        await mongoose.disconnect().catch(() => {});
    });
}
module.exports = { start, verifyDatabase };
