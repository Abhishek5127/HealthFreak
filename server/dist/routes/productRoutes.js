"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.productRouter = void 0;
const express_1 = require("express");
const multer_1 = __importDefault(require("multer"));
const authMiddleware_js_1 = require("../middleware/authMiddleware.js");
const imageValidator_js_1 = require("../nutrition/imageValidator.js");
const productCompareService_js_1 = require("../services/productCompareService.js");
exports.productRouter = (0, express_1.Router)();
exports.productRouter.use(authMiddleware_js_1.authenticateSupabaseToken);
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const upload = (0, multer_1.default)({
    storage: multer_1.default.memoryStorage(),
    limits: {
        fileSize: 4 * 1024 * 1024,
        files: 1,
    },
    fileFilter: (_req, file, cb) => {
        if (ALLOWED_MIME_TYPES.has(file.mimetype.toLowerCase())) {
            cb(null, true);
        }
        else {
            cb(new Error('Invalid file format. Only JPEG, PNG, and WebP images are allowed.'));
        }
    },
});
const handleUpload = (req, res, next) => {
    upload.single('image')(req, res, (err) => {
        if (err) {
            if (err instanceof multer_1.default.MulterError && err.code === 'LIMIT_FILE_SIZE') {
                return res.status(400).json({
                    success: false,
                    error: 'File size exceeds maximum allowed limit of 4MB.',
                });
            }
            return res.status(400).json({
                success: false,
                error: err.message || 'File upload error',
            });
        }
        next();
    });
};
function parseStringArray(val) {
    if (Array.isArray(val))
        return val.map(String);
    if (typeof val === 'string' && val.trim().startsWith('[')) {
        try {
            const parsed = JSON.parse(val);
            return Array.isArray(parsed) ? parsed.map(String) : [];
        }
        catch {
            return [];
        }
    }
    if (typeof val === 'string' && val.trim()) {
        return val.split(',').map((s) => s.trim()).filter(Boolean);
    }
    return [];
}
/**
 * POST /api/products/lookup
 * Looks up a barcode via Open Food Facts + harmful ingredients audit & optional translation
 */
exports.productRouter.post('/lookup', async (req, res) => {
    try {
        const barcode = String(req.body?.barcode || '').trim();
        if (!barcode) {
            res.status(400).json({ success: false, error: 'Barcode is required.' });
            return;
        }
        const targetLang = String(req.body?.targetLang || 'English');
        const userGoals = parseStringArray(req.body?.userGoals);
        const userAllergens = parseStringArray(req.body?.userAllergens);
        const product = await productCompareService_js_1.ProductCompareService.lookupBarcode(barcode, targetLang, userGoals, userAllergens);
        if (!product) {
            res.status(404).json({
                success: false,
                notFound: true,
                error: `No product found for barcode ${barcode}. Snap the ingredients label photo or search by name!`,
            });
            return;
        }
        res.json({ success: true, product });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Barcode lookup failed.' });
    }
});
/**
 * POST /api/products/search
 * Search product by barcode OR product/brand name
 */
exports.productRouter.post('/search', async (req, res) => {
    try {
        const query = String(req.body?.query || '').trim();
        if (!query) {
            res.status(400).json({ success: false, error: 'Search query is required.' });
            return;
        }
        const targetLang = String(req.body?.targetLang || 'English');
        const userGoals = parseStringArray(req.body?.userGoals);
        const userAllergens = parseStringArray(req.body?.userAllergens);
        const results = await productCompareService_js_1.ProductCompareService.searchByQuery(query, targetLang, userGoals, userAllergens);
        res.json({
            success: true,
            results,
            product: results[0] || null,
        });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Product search failed.' });
    }
});
/**
 * POST /api/products/analyze-image
 * Extracts nutrition + ingredients + harmful additives directly from product/label photo (zero retention)
 */
exports.productRouter.post('/analyze-image', handleUpload, async (req, res) => {
    let imageBuffer = null;
    let mimeType = 'image/jpeg';
    try {
        if (req.file) {
            imageBuffer = req.file.buffer;
            mimeType = req.file.mimetype;
        }
        else if (req.body?.imageBase64) {
            const cleanedBase64 = String(req.body.imageBase64).replace(/^data:image\/\w+;base64,/, '');
            imageBuffer = Buffer.from(cleanedBase64, 'base64');
            if (req.body.mimeType) {
                mimeType = String(req.body.mimeType);
            }
        }
        if (!imageBuffer) {
            res.status(400).json({ success: false, error: 'No product photo provided.' });
            return;
        }
        if (imageBuffer.length > 4 * 1024 * 1024) {
            res.status(400).json({ success: false, error: 'Image size exceeds 4MB limit.' });
            return;
        }
        const magic = (0, imageValidator_js_1.isValidImageMagicBytes)(imageBuffer);
        if (!magic.valid) {
            res.status(400).json({
                success: false,
                error: 'Invalid image format. Please use JPEG, PNG, or WebP.',
            });
            return;
        }
        const targetLang = String(req.body?.targetLang || 'English');
        const userGoals = parseStringArray(req.body?.userGoals);
        const userAllergens = parseStringArray(req.body?.userAllergens);
        const product = await productCompareService_js_1.ProductCompareService.analyzeProductImage(imageBuffer, mimeType, targetLang, userGoals, userAllergens);
        res.json({ success: true, product });
    }
    catch (err) {
        res.status(500).json({
            success: false,
            error: err?.message || 'Unable to scan product label image.',
        });
    }
    finally {
        if (req.file) {
            req.file.buffer = null;
        }
        imageBuffer = null;
    }
});
/**
 * POST /api/products/translate
 * Translates scanned products list into user's chosen language
 */
exports.productRouter.post('/translate', async (req, res) => {
    try {
        const products = Array.isArray(req.body?.products) ? req.body.products : [];
        const targetLang = String(req.body?.targetLang || 'English');
        const translated = await productCompareService_js_1.ProductCompareService.translateProducts(products, targetLang);
        res.json({ success: true, products: translated });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Translation failed.' });
    }
});
/**
 * POST /api/products/suggest-dishes
 * Powers "Find a dish from the selected ingredients"
 */
exports.productRouter.post('/suggest-dishes', async (req, res) => {
    try {
        const products = Array.isArray(req.body?.products) ? req.body.products : [];
        const targetLang = String(req.body?.targetLang || 'English');
        const dietaryPreference = String(req.body?.dietaryPreference || 'vegetarian');
        const userGoals = parseStringArray(req.body?.userGoals);
        const dishes = await productCompareService_js_1.ProductCompareService.suggestDishes(products, targetLang, dietaryPreference, userGoals);
        res.json({ success: true, dishes });
    }
    catch (err) {
        res.status(500).json({ success: false, error: err?.message || 'Dish suggestion failed.' });
    }
});
