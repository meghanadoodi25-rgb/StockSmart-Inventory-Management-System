const router = require("express").Router();
const inventory = require("../controllers/inventoryController");

router.get("/low-stock", inventory.lowStock);
router.get("/stock-transactions", inventory.history);
router.post("/:id/stock-in", inventory.stockIn);
router.post("/:id/stock-out", inventory.stockOut);

module.exports = router;
