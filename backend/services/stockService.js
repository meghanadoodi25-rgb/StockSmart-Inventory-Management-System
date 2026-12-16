const { createHash } = require("node:crypto");
const Product = require("../models/Product");
const StockTransaction = require("../models/StockTransaction");
const { MAX_STOCK } = require("../../shared/inventory.mjs");

// Use MongoDB's existing unique _id index without changing legacy ObjectId types.
// Compare the full UUID too, so even a truncated hash collision fails closed.
function replay(saved, request) {
    if (saved.operationId !== request.operationId ||
        String(saved.performedBy) !== String(request.performedBy) ||
        String(saved.productId) !== request.productId || saved.type !== request.type ||
        saved.quantity !== request.quantity || saved.reason !== request.reason) {
        return { conflict: "Operation ID already used for a different request." };
    }
    return { transaction: saved, replayed: true };
}

async function changeStock(request) {
    const { productId, type, quantity, operationId } = request;
    const id = createHash("sha256").update(operationId).digest("hex").slice(0, 24);
    const delta = type === "IN" ? quantity : -quantity;
    try {
        return await Product.db.transaction(async session => {
            // Repeat this check on every driver retry, before testing today's balance.
            const prior = await StockTransaction.findById(id).session(session).lean();
            if (prior) return replay(prior, request);

            // $inc bypasses Mongoose validators; enforce bounds in the atomic predicate.
            const bounds = delta < 0 ? { $gte: quantity } : { $lte: MAX_STOCK - quantity };
            const before = await Product.findOneAndUpdate(
                { _id: productId, stockQuantity: bounds },
                { $inc: { stockQuantity: delta } },
                { session, returnDocument: "before" }
            );
            if (!before) {
                if (!await Product.exists({ _id: productId }).session(session)) return null;
                return { conflict: delta < 0 ? "Insufficient stock." : "Stock limit exceeded." };
            }
            const previousStock = before.stockQuantity;
            const transaction = await new StockTransaction({
                ...request, _id: id, previousStock, updatedStock: previousStock + delta
            }).save({ session });
            return { transaction, replayed: false };
        }, { readPreference: "primary", readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } });
    } catch (error) {
        // A duplicate insert aborts the losing transaction, including its $inc.
        // Resolve the winner outside the aborted session, never retry a bare increment.
        if (error.code !== 11000 && !error.hasErrorLabel?.("UnknownTransactionCommitResult")) throw error;
        const winner = await StockTransaction.findById(id).read("primary").readConcern("majority").lean();
        if (winner) return replay(winner, request);
        return { uncertain: true };
    }
}

module.exports = changeStock;
