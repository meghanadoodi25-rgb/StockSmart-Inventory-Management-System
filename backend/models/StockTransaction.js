const mongoose = require("mongoose");
const { MAX_STOCK, operationPattern, validText, limits } = require("../../shared/inventory.mjs");

const count = { type: Number, required: true, min: 0, validate: Number.isSafeInteger };
const schema = new mongoose.Schema({
    productId: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true },
    type: { type: String, enum: ["IN", "OUT"], required: true },
    quantity: { ...count, min: 1, max: MAX_STOCK },
    previousStock: count,
    updatedStock: count,
    reason: { type: String, required: true, trim: true, validate: value => validText(value, limits.reason) },
    // Existing rows remain readable. Require attribution only on new inserts.
    operationId: { type: String, immutable: true, match: operationPattern, required() { return this.isNew; } },
    performedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", immutable: true, required() { return this.isNew; } },
    performedByName: { type: String, immutable: true, required() { return this.isNew; } },
    timestamp: { type: Date, default: Date.now, required: true }
});

schema.index({ productId: 1, timestamp: -1, _id: -1 });
schema.index({ timestamp: -1, _id: -1 });

module.exports = mongoose.model("StockTransaction", schema);
