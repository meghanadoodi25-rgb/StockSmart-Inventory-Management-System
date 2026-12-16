const Product = require("../models/Product");
const StockTransaction = require("../models/StockTransaction");

const emptyTotals = {
    totalProducts: 0,
    totalStockQuantity: 0,
    totalInventoryValue: 0,
    lowStockCount: 0,
    outOfStockCount: 0
};

function inventorySummary() {
    // Keep decimal precision through multiplication and summation.
    const totals = {
        totalProducts: { $sum: 1 },
        totalStockQuantity: { $sum: "$stockQuantity" },
        totalInventoryValue: { $sum: "$inventoryValue" }
    };
    return Product.aggregate([
        { $set: { inventoryValue: { $multiply: [{ $toDecimal: "$price" }, "$stockQuantity"] } } },
        { $facet: {
            totals: [
                { $group: {
                    _id: null,
                    ...totals,
                    lowStockCount: { $sum: { $cond: [{ $lte: ["$stockQuantity", "$minimumStockLevel"] }, 1, 0] } },
                    outOfStockCount: { $sum: { $cond: [{ $eq: ["$stockQuantity", 0] }, 1, 0] } }
                } },
                { $project: { _id: 0, totalProducts: 1, totalStockQuantity: 1,
                    lowStockCount: 1, outOfStockCount: 1, totalInventoryValue: { $toDouble: "$totalInventoryValue" } } }
            ],
            categories: [
                { $group: { _id: "$category", ...totals } },
                { $sort: { _id: 1 } },
                { $project: { _id: 0, category: "$_id", totalProducts: 1,
                    totalStockQuantity: 1, totalInventoryValue: { $toDouble: "$totalInventoryValue" } } }
            ],
            topProducts: [
                { $sort: { inventoryValue: -1, _id: 1 } },
                { $limit: 5 },
                { $project: { name: 1, sku: 1, category: 1, price: 1, stockQuantity: 1,
                    inventoryValue: { $toDouble: "$inventoryValue" } } }
            ]
        } }
    ]);
}

async function summary(req, res) {
    const [[inventory], movements, recentTransactions] = await Promise.all([
        inventorySummary(),
        StockTransaction.aggregate([
            { $group: { _id: "$type", count: { $sum: 1 }, quantity: { $sum: "$quantity" } } }
        ]),
        // Use the existing compound index instead of sorting all history in a facet.
        StockTransaction.find().sort({ timestamp: -1, _id: -1 }).limit(10).lean()
    ]);

    const stockSummary = {
        IN: { count: 0, quantity: 0 },
        OUT: { count: 0, quantity: 0 }
    };
    for (const { _id, count, quantity } of movements) {
        if (Object.hasOwn(stockSummary, _id)) stockSummary[_id] = { count, quantity };
    }
    res.json({
        ...(inventory?.totals[0] ?? emptyTotals),
        categories: inventory?.categories ?? [],
        topProducts: inventory?.topProducts ?? [],
        recentTransactions,
        stockSummary
    });
}

module.exports = { summary };
