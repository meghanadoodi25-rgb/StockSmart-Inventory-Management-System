const mongoose = require("mongoose");

const { limits, MAX_STOCK, MAX_PRICE, validPrice, validText, skuPattern } = require("../../shared/inventory.mjs");
const text = max => ({
    type: String, required: true, trim: true, maxlength: max,
    validate: value => validText(value, max)
});
const stockCount = {
    type: Number,
    required: true,
    min: 0,
    max: MAX_STOCK,
    validate: {
        validator: Number.isSafeInteger,
        message: "{PATH} must be a whole number within the safe integer range"
    }
};

const productSchema = new mongoose.Schema({
    name: text(limits.name),
    sku: { ...text(limits.sku), match: skuPattern, uppercase: true, unique: true },
    category: text(limits.category),
    price: {
        type: Number,
        required: true,
        min: 0,
        max: MAX_PRICE,
        validate: { validator: validPrice, message: "Invalid price or precision" }
    },
    stockQuantity: stockCount,
    minimumStockLevel: stockCount,
    supplierName: text(limits.supplierName)
}, { timestamps: true });

module.exports = mongoose.model("Product", productSchema);
