const express = require("express");
const path = require("node:path");
const fs = require("node:fs");
const configureSecurity = require("./middleware/security");

function createApp(env, database) {
    const app = express();
    const production = env.NODE_ENV === "production";
    configureSecurity(app, env);
    app.get("/health", (req, res) => res.json({ status: "ok" }));
    app.get("/ready", async (req, res) => {
        const ready = await database.ready();
        res.status(ready ? 200 : 503).json({ status: ready ? "ready" : "unavailable" });
    });
    // Probes carry no application data. All other production traffic requires
    // TLS at a trusted proxy which overwrites incoming forwarding headers.
    if (production) app.use((req, res, next) => {
        if (!req.secure) return res.status(403).json({ error: "HTTPS required" });
        next();
    });
    app.use("/api", (req, res, next) => {
        if (!database.available()) return res.status(503).json({ error: "Service temporarily unavailable" });
        next();
    });
    app.use("/api/auth", require("./routes/authRoutes"));
    app.use("/api/users", require("./routes/userRoutes"));
    app.use("/api/products", require("./routes/productRoutes"));
    app.use("/api/dashboard", require("./routes/dashboardRoutes"));

    if (production) {
        const dist = path.resolve(__dirname, "../frontend/dist");
        const index = path.join(dist, "index.html");
        if (!fs.existsSync(index)) throw Error("Build frontend/dist before production startup");
        app.use(express.static(dist, { index: false, redirect: false }));
        app.get(["/", "/login", "/register", "/dashboard", "/products", "/inventory",
            "/history", "/alerts", "/users"], (req, res) => res.sendFile(index));
    } else {
        app.get("/", (req, res) => res.send("StockSmart API is running"));
    }
    app.use((req, res) => res.status(404).json({ error: "Route not found" }));
    app.use((error, req, res, next) => {
        if (res.headersSent) return next(error);
        if (error instanceof URIError || error.status === 400) {
            return res.status(400).json({ error: "Invalid request" });
        }
        console.error("Unhandled request error");
        res.status(500).json({ error: "Unable to complete request" });
    });
    return app;
}

module.exports = createApp;
