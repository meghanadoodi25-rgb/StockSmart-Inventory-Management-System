const express = require("express");
const { authenticate, authorize } = require("../middleware/auth");
const users = require("../controllers/userController");
const router = express.Router();

router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});
router.use(authenticate, authorize("Admin"), express.json({ limit: "1kb" }));
router.get("/", users.list);
router.post("/:id/approve", users.approve);
router.post("/:id/reject", users.reject);
router.post("/:id/suspend", users.suspend);
router.post("/:id/reactivate", users.reactivate);

router.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if ([400, 413, 415].includes(err.status)) {
        return res.status(err.status).json({ error: "Invalid account request" });
    }
    res.status(500).json({ error: "Unable to process account request" });
});

module.exports = router;
