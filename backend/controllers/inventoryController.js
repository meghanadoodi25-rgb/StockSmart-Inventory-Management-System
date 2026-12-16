const mongoose = require("mongoose");
const Product = require("../models/Product");
const StockTransaction = require("../models/StockTransaction");
const changeStock = require("../services/stockService");
const { movementError } = require("../../shared/inventory.mjs");

function movement(type) {
    return async (req, res) => {
        const error = movementError(req.body);
        if (error) return res.status(400).json({ error });
        const { quantity, operationId, reason } = req.body;
        const result = await changeStock({
            productId: req.params.id.toLowerCase(), type, quantity,
            operationId: operationId.toLowerCase(), reason: reason.trim(),
            performedBy: req.user._id, performedByName: req.user.name
        });
        if (!result) return res.status(404).json({ error: "Product not found" });
        if (result.uncertain) return res.status(503).json({ error: "Outcome unknown. Retry with the same operation ID." });
        if (result.conflict) return res.status(409).json({ error: result.conflict });
        res.status(result.replayed ? 200 : 201).json(result.transaction);
    };
}

async function history(req, res) {
    const { productId } = req.query;
    if (Object.keys(req.query).some(key => key !== "productId") ||
        (productId !== undefined && !mongoose.isObjectIdOrHexString(productId))) {
        return res.status(400).json({ error: "Invalid product ID" });
    }
    const filter = productId ? { productId } : {};
    res.json(await StockTransaction.find(filter).sort({ timestamp: -1, _id: -1 }).lean());
}

async function lowStock(req, res) {
    res.json(await Product.find({
        $expr: { $lte: ["$stockQuantity", "$minimumStockLevel"] }
    }).lean());
}

module.exports = { stockIn: movement("IN"), stockOut: movement("OUT"), history, lowStock };
