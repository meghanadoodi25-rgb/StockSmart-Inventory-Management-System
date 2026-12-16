const mongoose = require("mongoose");
const User = require("../models/User");
require("dotenv").config({ path: require("node:path").join(__dirname, "../.env"), quiet: true });

async function promote() {
    const id = process.argv[2];
    if (!mongoose.isObjectIdOrHexString(id)) throw new Error("Invalid user ID");
    await mongoose.connect(process.env.MONGO_URI);
    // Pending accounts must be approved before promotion. Legacy Staff are active.
    const result = await User.updateOne({
        _id: id, role: "Staff",
        $or: [{ status: "Active" }, { status: { $exists: false } }]
    }, {
        $set: { role: "Admin", status: "Active" },
        $inc: { sessionVersion: 1 }
    }, { runValidators: true });
    if (!result.matchedCount) throw new Error("Active Staff account required");
    console.log("Admin role confirmed for user", id);
}

promote().catch(() => {
    console.error("Promotion failed. Check the active Staff account ID and database connection.");
    process.exitCode = 1;
}).finally(() => mongoose.disconnect());
