const router = require("express").Router();
const { authenticate, authorize } = require("../middleware/auth");
const { summary } = require("../controllers/dashboardController");

router.get("/summary", authenticate, authorize("Admin", "Staff"), summary);

router.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const unavailable = error.name === "MongoServerSelectionError";
    res.status(unavailable ? 503 : 500).json({ error: "Dashboard summary unavailable" });
});

module.exports = router;
