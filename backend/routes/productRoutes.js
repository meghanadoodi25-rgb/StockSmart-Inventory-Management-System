const express = require("express");
const mongoose = require("mongoose");
const products = require("../controllers/productController");

const router = express.Router();
const { authenticate, authorize } = require("../middleware/auth");
const read = authorize("Admin", "Staff");
const write = authorize("Admin");
router.use(authenticate);
router.use((req, res, next) => {
    const permission = ["GET", "HEAD"].includes(req.method) ? read : write;
    permission(req, res, next);
});
router.use(express.json());

function validateId(req, res, next, id) {
    if (!mongoose.isObjectIdOrHexString(id)) {
        return res.status(400).json({ error: "Invalid product ID" });
    }
    next();
}

const inventoryRoutes = require("./inventoryRoutes");
router.param("id", validateId);
inventoryRoutes.param("id", validateId);
router.use(inventoryRoutes);

router.post("/", products.validateBody, products.addProduct);
router.get("/", products.getProducts);
router.get("/:id", products.getProduct);
router.put("/:id", products.validateBody, products.updateProduct);
router.delete("/:id", products.deleteProduct);

router.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error.type === "entity.parse.failed") {
        return res.status(400).json({ error: "Invalid JSON" });
    }
    if (error.status === 413 || error.status === 415) {
        return res.status(error.status).json({ error: "Request body too large or unsupported" });
    }
    if (error instanceof mongoose.Error.ValidationError) {
        return res.status(400).json({ error: "Product validation failed" });
    }
    if (error.code === 11000) {
        return res.status(409).json({ error: "SKU already exists" });
    }
    if (error.code === 20 || error.code === 263 || error.name === "MongoServerSelectionError") {
        return res.status(503).json({ error: "Database unavailable or transactions unsupported" });
    }
    console.error("Product request failed", error.name);
    res.status(500).json({ error: "Unable to complete product request" });
});

module.exports = router;
