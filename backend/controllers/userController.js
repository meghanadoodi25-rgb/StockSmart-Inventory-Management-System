const mongoose = require("mongoose");
const User = require("../models/User");

const fields = "name email role status registeredAt";

function staffProfile(user) {
    return {
        _id: user._id, name: user.name, email: user.email, role: user.role,
        status: User.accountStatus(user),
        registeredAt: user.registeredAt ?? user._id.getTimestamp(),
        estimatedDate: !user.registeredAt
    };
}

async function list(req, res) {
    const users = await User.find({ role: "Staff" }).select(fields).sort({ _id: -1 }).lean();
    res.json(users.map(staffProfile));
}

function transition(from, to) {
    return async (req, res) => {
        const { id } = req.params;
        if (!mongoose.isObjectIdOrHexString(id)) {
            return res.status(400).json({ error: "Invalid account ID" });
        }
        if (req.user._id.equals(id)) {
            return res.status(403).json({ error: "You cannot change your own account" });
        }
        if (req.body !== undefined && (!req.body || Array.isArray(req.body) ||
            typeof req.body !== "object" || Object.keys(req.body).length)) {
            return res.status(400).json({ error: "Account actions accept no fields" });
        }
        // Check both role and previous status in the write to prevent competing decisions.
        const filter = { _id: id, role: "Staff" };
        if (from === "Active") {
            filter.$or = [{ status: "Active" }, { status: { $exists: false } }];
        } else {
            filter.status = from;
        }
        const update = { $set: { status: to } };
        if (to === "Suspended") update.$inc = { sessionVersion: 1 };
        const user = await User.findOneAndUpdate(filter, update, {
            returnDocument: "after", runValidators: true
        }).select(fields).lean();
        if (!user) {
            return res.status(409).json({ error: "Account unavailable or status changed. Refresh the list." });
        }
        res.json(staffProfile(user));
    };
}

module.exports = {
    list,
    approve: transition("Pending", "Active"),
    reject: transition("Pending", "Rejected"),
    suspend: transition("Active", "Suspended"),
    reactivate: transition("Suspended", "Active")
};
