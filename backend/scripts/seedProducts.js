const path = require("node:path");
const mongoose = require("mongoose");
const Product = require("../models/Product");

// Prices are INR per listed item or pack. Keep SKUs stable across runs.
const products = [
    // SKU, name, category, price, stock quantity, minimum stock, supplier
    ["SS-DEMO-EL01", "Wireless Mouse", "Electronics", 699, 42, 10, "Nehru Place Peripherals"],
    ["SS-DEMO-EL02", "USB-C Charger 30 W", "Electronics", 1299, 6, 10, "Deccan Digital Supplies"],
    ["SS-DEMO-EL03", "Bluetooth Earbuds", "Electronics", 1799, 0, 8, "Deccan Digital Supplies"],
    ["SS-DEMO-EL04", "USB-C Cable 1.5 m", "Electronics", 349, 85, 20, "Nehru Place Peripherals"],

    ["SS-DEMO-GR01", "Basmati Rice 5 kg", "Groceries", 649, 38, 12, "Punjab Grain Traders"],
    ["SS-DEMO-GR02", "Toor Dal 1 kg", "Groceries", 159, 75, 20, "Sahyadri Food Distributors"],
    ["SS-DEMO-GR03", "Sunflower Oil 1 L", "Groceries", 149, 15, 15, "Sahyadri Food Distributors"],
    ["SS-DEMO-GR04", "Assam Tea 500 g", "Groceries", 275, 0, 10, "Brahmaputra Tea Traders"],

    ["SS-DEMO-CL01", "Cotton Crew Neck T-Shirt - Navy M", "Clothing", 499, 32, 8, "Tiruppur Cotton Works"],
    ["SS-DEMO-CL02", "Straight Fit Jeans - Indigo 32", "Clothing", 1499, 4, 6, "Ahmedabad Denim House"],
    ["SS-DEMO-CL03", "Printed Cotton Kurta - Teal L", "Clothing", 899, 21, 5, "Jaipur Cotton Craft"],
    ["SS-DEMO-CL04", "Ankle Socks - Pack of 3", "Clothing", 249, 54, 12, "Tiruppur Cotton Works"],

    ["SS-DEMO-ST01", "A4 Copier Paper 75 GSM - 500 Sheets", "Stationery", 325, 9, 12, "Pune Paper Mart"],
    ["SS-DEMO-ST02", "Blue Ballpoint Pens - Pack of 10", "Stationery", 100, 120, 25, "Vidya Office Supplies"],
    ["SS-DEMO-ST03", "A5 Ruled Notebook - 200 Pages", "Stationery", 95, 68, 20, "Pune Paper Mart"],
    ["SS-DEMO-ST04", "Desk Stapler No. 10", "Stationery", 135, 0, 5, "Vidya Office Supplies"],

    ["SS-DEMO-HA01", "Electric Kettle 1.5 L", "Home Appliances", 1199, 16, 4, "Kaveri Home Essentials"],
    ["SS-DEMO-HA02", "Mixer Grinder 750 W - 3 Jars", "Home Appliances", 3499, 3, 5, "Kaveri Home Essentials"],
    ["SS-DEMO-HA03", "Dry Iron 1000 W", "Home Appliances", 899, 24, 6, "Konkan Electricals"],
    ["SS-DEMO-HA04", "Induction Cooktop 1800 W", "Home Appliances", 2399, 11, 3, "Konkan Electricals"]
].map(([sku, name, category, price, stockQuantity, minimumStockLevel, supplierName]) =>
    ({ sku, name, category, price, stockQuantity, minimumStockLevel, supplierName })
);

async function seed() {
    require("dotenv").config({ path: path.join(__dirname, "../.env"), quiet: true });
    if (!process.env.MONGO_URI) throw new Error("Missing database configuration");
    await mongoose.connect(process.env.MONGO_URI);
    await Product.init();

    let inserted = 0;
    for (const product of products) {
        try {
            // Insert only. The unique SKU index also protects concurrent runs.
            await Product.create(product);
            inserted++;
        } catch (error) {
            if (error.code !== 11000 || error.keyPattern?.sku !== 1) throw error;
        }
    }
    console.log("Products inserted:", inserted, "| Existing SKUs skipped:", products.length - inserted);
}

if (require.main === module) {
    seed().finally(() => mongoose.disconnect()).catch(() => {
        console.error("Seeding failed. Check database connectivity, configuration and product validation. It is safe to retry.");
        process.exitCode = 1;
    });
}
