const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const schema = new mongoose.Schema({
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: {
        type: String, required: true, trim: true, lowercase: true, unique: true,
        maxlength: 254, match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    },
    password: {
        type: String, required: true, select: false, minlength: 12,
        validate: value => Buffer.byteLength(value) <= 72 && Boolean(value.trim())
    },
    role: { type: String, enum: ["Staff", "Admin"], default: "Staff", required: true },
    status: {
        type: String, enum: ["Pending", "Active", "Rejected", "Suspended"],
        required: true, default: "Pending"
    },
    registeredAt: { type: Date, default: Date.now, immutable: true },
    sessionVersion: { type: Number, default: 0, min: 0 }
});

// Use lean reads for account checks so defaults never mask missing legacy fields.
schema.statics.accountStatus = user => user.status === undefined ? "Active" : user.status;

schema.pre("save", async function () {
    if (this.isModified("password")) this.password = await bcrypt.hash(this.password, 12);
});

module.exports = mongoose.model("User", schema);
