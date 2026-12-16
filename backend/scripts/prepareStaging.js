// Operator-only Atlas setup. No dotenv, URI arguments or application routes.
const mongoose = require("mongoose");
const { createInterface } = require("node:readline/promises");
const { Writable } = require("node:stream");
const { isDeepStrictEqual } = require("node:util");
const User = require("../models/User");

const database = "stocksmart_staging";
const username = "stocksmart_staging_app";
const email = "staging-owner@example.invalid";
const indexes = [
    ["users", { email: 1 }, true],
    ["products", { sku: 1 }, true],
    ["stocktransactions", { timestamp: -1, _id: -1 }],
    ["stocktransactions", { productId: 1, timestamp: -1, _id: -1 }]
];

function atlasUri(host) {
    if (!/^stocksmart-staging\.[a-z0-9]+\.mongodb\.net$/.test(host)) throw Error("Unexpected host");
    return "mongodb+srv://" + host + "/" + database + "?retryWrites=true&w=majority";
}

function requireStaging(db) {
    if (db.databaseName !== database) throw Error("Unexpected database");
}

async function prepare(db, verifyOnly) {
    requireStaging(db);
    const hello = await db.command({ hello: 1 });
    if (!hello.setName || !hello.logicalSessionTimeoutMinutes) throw Error("Replica set required");
    for (const [collection, key, unique] of indexes) {
        const target = db.collection(collection);
        // createIndex also creates a missing collection with its standard _id index.
        if (!verifyOnly) await target.createIndex(key, unique ? { unique: true } : {});
        const found = await target.listIndexes().toArray();
        if (!found.some(i => i.key._id === 1) || !found.some(i =>
            isDeepStrictEqual(Object.entries(i.key), Object.entries(key)) &&
            Boolean(i.unique) === Boolean(unique) && !i.sparse && !i.partialFilterExpression && !i.hidden
        )) throw Error("Required index unavailable");
    }
}

async function firstAdmin(connection, password) {
    requireStaging(connection.db);
    if (await connection.db.collection("users").findOne({}, { projection: { _id: 1 } })) {
        throw Error("Account already present");
    }
    // A fixed unique email also prevents duplicate owners on concurrent runs.
    const Model = connection.model("User", User.schema);
    await Model.create({ name: "Staging Owner", email, password, role: "Admin", status: "Active" });
}

async function prompt(label) {
    process.stdout.write(label + " (hidden): ");
    const reader = createInterface({ input: process.stdin, terminal: true, historySize: 0,
        output: new Writable({ write(_chunk, _encoding, done) { done(); } }) });
    const abort = new AbortController();
    reader.once("SIGINT", () => abort.abort());
    try {
        return await reader.question("", { signal: abort.signal });
    } finally {
        reader.close();
        process.stdout.write("\n");
    }
}

async function main() {
    const mode = process.argv[2];
    if (!process.stdin.isTTY || !process.stdout.isTTY || process.argv.length !== 3 ||
        !["prepare", "verify", "admin"].includes(mode)) throw Error("Interactive command required");
    const uri = atlasUri((await prompt("Atlas staging SRV hostname only")).trim().toLowerCase());
    const pass = await prompt("Restricted staging database password");
    if (!pass) throw Error("Missing password");
    const connection = mongoose.createConnection();
    try {
        await connection.openUri(uri, { user: username, pass, authSource: "admin", tls: true,
            autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 12000 });
        await prepare(connection.db, mode !== "prepare");
        console.log("Staging replica set, collections and indexes verified.");
        if (mode === "admin") {
            const password = await prompt("New independent staging owner password");
            if (password === pass || password.trim().length < 16 || Buffer.byteLength(password) > 72 ||
                password !== await prompt("Confirm staging owner password")) throw Error("Invalid password");
            await firstAdmin(connection, password);
            console.log("Created the first staging application administrator.");
        }
    } finally { await connection.close(); }
}

if (require.main === module) main().catch(() => {
    console.error("Staging setup stopped. Check mode, staging host, access, indexes and account prerequisites.");
    process.exitCode = 1;
});
module.exports = { atlasUri, prepare, firstAdmin };
