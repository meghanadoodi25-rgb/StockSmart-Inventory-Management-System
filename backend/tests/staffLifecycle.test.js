// Standalone test process. No server.js, dotenv, database connection or real records.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { once } = require("node:events");
const express = require("express");
const { headersFor, loginSession } = require("./sessionClient");
const bcrypt = require("bcryptjs");
const User = require("../models/User");

test("Staff lifecycle, legacy compatibility and access control", async t => {
    const secret = randomBytes(48).toString("hex");
    process.env.JWT_SECRET = secret;
    const password = randomBytes(24).toString("hex");
    const hash = await bcrypt.hash(password, 12);
    const legacy = role => ({
        _id: new User()._id, email: role.toLowerCase() + "@example.test",
        name: role, role, password: hash
    });
    const admin = legacy("Admin");
    const staff = legacy("Staff");
    const records = [admin, staff];
    const matches = (row, filter) => Object.entries(filter).every(([key, value]) => {
        if (key === "$or") return value.some(condition => matches(row, condition));
        if (key === "_id") return row._id.equals(value);
        if (value?.$exists === false) return !(key in row);
        return row[key] === value;
    });
    const find = filter => records.find(row => matches(row, filter));
    // Stub only storage. Exercise the actual schemas, password hook, query casting,
    // Express middleware, JWT verification and request handlers.
    const collection = User.collection;
    t.mock.method(collection, "insertOne", async doc => {
        if (find({ email: doc.email })) throw Object.assign(new Error("duplicate"), { code: 11000 });
        records.push(doc);
        return { insertedId: doc._id };
    });
    t.mock.method(collection, "findOne", async filter => find(filter) || null);
    t.mock.method(collection, "find", filter => ({
        toArray: async () => records.filter(row => matches(row, filter))
    }));
    t.mock.method(collection, "findOneAndUpdate", async (filter, update) => {
        const row = find(filter);
        if (!row) return null;
        Object.assign(row, update.$set);
        if (update.$inc) row.sessionVersion = (row.sessionVersion ?? 0) + update.$inc.sessionVersion;
        return row;
    });
    const app = express();
    require("../middleware/security")(app, {});
    app.use("/api/auth", require("../routes/authRoutes"));
    app.use("/api/users", require("../routes/userRoutes"));
    app.use("/api/products", require("../routes/productRoutes"));
    app.use("/api/dashboard", require("../routes/dashboardRoutes"));
    const server = app.listen(0, "127.0.0.1");
    t.after(() => { server.close(); server.closeAllConnections(); });
    await once(server, "listening");
    const base = "http://127.0.0.1:" + server.address().port + "/api";
    async function request(path, expected, actor, body, method = body ? "POST" : "GET") {
        const headers = await headersFor(base, path, actor, method);
        const response = await fetch(base + path, { method, headers, body: JSON.stringify(body) });
        assert.equal(response.status, expected, method + " " + path + " returned " + response.status);
        if (expected === 404) return;
        const result = await response.json();
        assert.ok(!JSON.stringify(result).includes(hash));
        assert.ok(!JSON.stringify(result).includes(password));
        if (expected >= 400) assert.ok(!result.token);
        return path === "/auth/login" && expected === 200 ? loginSession(response, result) : result;
    }
    function login(email, status, pass = password) {
        return request("/auth/login", status, null, { email, password: pass });
    }
    const registration = { name: "New staff", email: "new@example.test", password };
    const register = (data, code = 202) => request("/auth/register", code, null, data);
    const adminToken = await login(admin.email, 200);
    const staffToken = await login(staff.email, 200);
    const oldToken = await login(staff.email, 200);
    const action = (id, verb, expected, token = adminToken, body = {}) =>
        request("/users/" + id + "/" + verb, expected, token, body);

    await request("/users", 401);
    await request("/users", 403, staffToken);
    await request("/users", 403, oldToken);
    await request("/products", 403, staffToken, {});
    await action(admin._id, "suspend", 403);
    await request("/users/" + admin._id, 404, adminToken, undefined, "DELETE");
    await register({ ...registration, role: "Admin" }, 400);
    await register({ ...registration, status: "Active" }, 400);
    const accepted = await register(registration);
    assert.deepEqual(Object.keys(accepted), ["message"]);
    assert.deepEqual(await register(registration), accepted);
    assert.equal(records.length, 3);
    const pending = records[2];
    assert.equal(pending.role, "Staff");
    assert.equal(pending.status, "Pending");
    assert.ok(await bcrypt.compare(password, pending.password));
    const denied = await login(registration.email, 401);
    assert.deepEqual(await login("unknown@example.test", 401), denied);
    assert.deepEqual(await login(staff.email, 401, password + "x"), denied);
    const rows = await request("/users", 200, adminToken);
    assert.equal(rows.length, 2);
    assert.ok(rows.every(row => row.role === "Staff" && !("password" in row) && row.registeredAt));
    assert.equal(rows.find(row => row.email === staff.email).status, "Active");
    assert.equal(rows.find(row => row.email === pending.email).estimatedDate, false);
    await action("invalid", "approve", 400);
    await action(pending._id, "approve", 403, staffToken);
    await action(pending._id, "approve", 400, adminToken, { role: "Admin" });
    await action(pending._id, "reactivate", 409);
    await action(pending._id, "approve", 200);
    await action(pending._id, "reject", 409);
    const approved = await login(pending.email, 200);
    assert.equal(approved.user.role, "Staff");
    await action(pending._id, "suspend", 200);
    assert.deepEqual(await login(pending.email, 401), denied);
    await request("/dashboard/summary", 401, approved);
    await request("/products/low-stock", 401, approved);
    await action(pending._id, "reactivate", 200);
    await request("/users", 401, approved);
    await request("/users", 403, await login(pending.email, 200));
    await action(staff._id, "suspend", 200);
    await request("/users", 401, oldToken);
    await action(staff._id, "reactivate", 200);
    await request("/users", 401, oldToken);
    await register({ ...registration, email: "second@example.test" });
    await action(records[3]._id, "reject", 200);
    await action(records[3]._id, "approve", 409);
    assert.deepEqual(await login(records[3].email, 401), denied);
    await login(admin.email, 429);
    assert.equal(admin.role, "Admin");
    assert.equal(staff.role, "Staff");
    assert.ok(staff.password === hash && admin.password === hash);
});
