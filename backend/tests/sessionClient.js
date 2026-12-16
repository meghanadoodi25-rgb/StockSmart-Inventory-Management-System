// Node fetch has no cookie jar. Keep each test identity's cookies isolated.
const assert = require("node:assert/strict");

function issuedCookie(response, name) {
    const header = response.headers.getSetCookie().find(line => line.startsWith(name + "="));
    assert.ok(header, "Expected session cookie missing");
    assert.ok(header.includes("HttpOnly"));
    return header.split(";")[0];
}

async function guestHeaders(base) {
    const response = await fetch(base + "/auth/csrf");
    assert.equal(response.status, 200);
    return {
        Cookie: issuedCookie(response, "stocksmart_guest"),
        "X-CSRF-Token": (await response.json()).csrfToken
    };
}

async function headersFor(base, path, actor, method) {
    const headers = { "Content-Type": "application/json" };
    if (path === "/auth/login" || path === "/auth/register") {
        return { ...headers, ...await guestHeaders(base) };
    }
    if (actor) {
        headers.Cookie = actor.cookie;
        if (method !== "GET") headers["X-CSRF-Token"] = actor.csrfToken;
    }
    return headers;
}

function loginSession(response, data) {
    assert.ok(!Object.hasOwn(data, "token"));
    assert.ok(data.csrfToken && data.expiresAt > Date.now());
    return { ...data, cookie: issuedCookie(response, "stocksmart_session") };
}

module.exports = { headersFor, loginSession, guestHeaders };
