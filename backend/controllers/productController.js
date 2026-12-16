const Product = require("../models/Product");
const { productError } = require("../../shared/inventory.mjs");

function validateBody(req, res, next) {
    const error = productError(req.body, req.method === "PUT");
    if (error) return res.status(400).json({ error });
    next();
}

async function addProduct(req, res) {
    const product = await Product.create(req.body);
    res.status(201).json(product);
}

async function getProducts(req, res) {
    res.json(await Product.find().lean());
}

function sendProduct(res, product) {
    if (!product) {
        return res.status(404).json({ error: "Product not found" });
    }
    res.json(product);
}

async function getProduct(req, res) {
    sendProduct(res, await Product.findById(req.params.id).lean());
}

async function updateProduct(req, res) {
    const product = await Product.findByIdAndUpdate(
        req.params.id,
        { $set: req.body },
        { returnDocument: "after", runValidators: true }
    );
    sendProduct(res, product);
}

async function deleteProduct(req, res) {
    sendProduct(res, await Product.findByIdAndDelete(req.params.id));
}

module.exports = { validateBody, addProduct, getProducts, getProduct, updateProduct, deleteProduct };
