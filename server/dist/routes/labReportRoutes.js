"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.labReportRouter = void 0;
const express_1 = require("express");
const multer_1 = __importDefault(require("multer"));
const index_js_1 = require("../config/index.js");
const authMiddleware_js_1 = require("../middleware/authMiddleware.js");
const labReportStore_js_1 = require("../db/labReportStore.js");
exports.labReportRouter = (0, express_1.Router)();
exports.labReportRouter.use(authMiddleware_js_1.authenticateSupabaseToken);
const ALLOWED_MIME_TYPES = new Set([
    'application/pdf',
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
]);
const upload = (0, multer_1.default)({
    storage: multer_1.default.memoryStorage(),
    limits: {
        fileSize: 10 * 1024 * 1024, // 10MB max for multi-page lab PDFs or high-res photos
        files: 1,
    },
    fileFilter: (_req, file, cb) => {
        const mime = file.mimetype.toLowerCase();
        if (ALLOWED_MIME_TYPES.has(mime)) {
            cb(null, true);
        }
        else {
            cb(new Error('Invalid file format. Please upload a PDF, JPEG, PNG, or WebP report.'));
        }
    },
});
const handleUpload = (req, res, next) => {
    upload.single('report')(req, res, (err) => {
        if (err) {
            if (err instanceof multer_1.default.MulterError && err.code === 'LIMIT_FILE_SIZE') {
                return res.status(400).json({
                    success: false,
                    error: 'File size exceeds maximum allowed limit of 10MB.',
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
const labReportStore = labReportStore_js_1.LabReportStore.getInstance();
const ANALYSIS_PROMPT = `You are a clinical medical document validator and lab report analyzer.
Inspect the attached file carefully.

STEP 1 — STRICT DOCUMENT VALIDATION:
Determine if this file is genuinely a medical, diagnostic, clinical, or health report (for example: blood test, CBC, lipid panel, HbA1c, thyroid, liver/kidney function, urinalysis, radiology/X-ray/MRI/CT/ultrasound report, pathology report, or doctor's clinical prescription/summary).
If it is NOT a medical/health report (for example: a payment/UPI screenshot, bank receipt, invoice, selfie, chat screenshot, meme, random photo, food photo, or unrelated document), you MUST set "isMedicalReport": false and explain clearly in "rejectionReason" what the image actually appears to be. Do NOT invent or fabricate any biomarkers.

STEP 2 — IF VALID MEDICAL REPORT ("isMedicalReport": true):
Extract the actual values visible in the report into JSON:
{
  "isMedicalReport": true,
  "title": "Short descriptive report title (e.g., Lipid & Metabolic Panel, Ultrasound Abdomen Report, Doctor Prescription)",
  "date": "Report date if visible, or Today",
  "labName": "Lab or hospital/clinic name if visible, else Uploaded Report",
  "summary": "2-3 clear, patient-friendly sentences summarizing overall findings, what is normal, and what needs attention.",
  "coachRecommendation": "3-4 practical precautions, diet/hydration/lifestyle steps, and doctor follow-up guidance based ONLY on the actual findings in this report. Always remind the user to consult their physician for medical decisions.",
  "biomarkers": [
    {
      "id": "bio_1",
      "name": "Test/Marker or Finding Name",
      "value": 0,
      "unit": "Unit (or empty string if qualitative)",
      "referenceRange": "Reference range if shown, else N/A",
      "status": "optimal" | "normal" | "borderline" | "attention",
      "category": "e.g. Metabolic, Thyroid, Lipid, Hematology, Imaging, Clinical",
      "insight": "2-3 plain-English sentences explaining what this measured value means vs the normal range, why it matters, and any relevant precaution."
    }
  ]
}

If "isMedicalReport": false, return ONLY:
{
  "isMedicalReport": false,
  "rejectionReason": "Clear 1-2 sentence explanation (e.g. 'This appears to be a payment screenshot rather than a medical or lab report. Please upload a valid diagnostic or health report.')"
}

Return ONLY valid JSON with no markdown fences.`;
/**
 * POST /api/lab-reports/analyze
 * Sends uploaded medical/lab report to Gemini Vision, validates it,
 * stores valid reports in PostgreSQL/Supabase, and returns the structured analysis.
 */
exports.labReportRouter.post('/analyze', handleUpload, async (req, res) => {
    try {
        const authUser = req.user;
        if (!authUser?.id) {
            return res.status(401).json({ success: false, error: 'Unauthorized' });
        }
        const apiKey = index_js_1.config.gemini.apiKey || process.env.EXPO_PUBLIC_GEMINI_API_KEY || '';
        if (!apiKey) {
            return res.status(500).json({
                success: false,
                error: 'Gemini API key is not configured on the server.',
            });
        }
        let base64Data = '';
        let mimeType = 'image/jpeg';
        let fileName = 'Uploaded_Report';
        if (req.file) {
            base64Data = req.file.buffer.toString('base64');
            mimeType = req.file.mimetype === 'image/jpg' ? 'image/jpeg' : req.file.mimetype;
            fileName = req.file.originalname || fileName;
        }
        else if (req.body?.base64Data) {
            base64Data = String(req.body.base64Data);
            mimeType = String(req.body.mimeType || 'image/jpeg');
            fileName = String(req.body.fileName || fileName);
        }
        else {
            return res.status(400).json({
                success: false,
                error: 'No report file provided.',
            });
        }
        const model = index_js_1.config.gemini.visionModel || index_js_1.config.gemini.model || 'gemini-2.0-flash';
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
        const geminiRes = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                contents: [
                    {
                        parts: [
                            { text: ANALYSIS_PROMPT },
                            {
                                inlineData: {
                                    mimeType,
                                    data: base64Data,
                                },
                            },
                        ],
                    },
                ],
                generationConfig: {
                    temperature: 0.1,
                    responseMimeType: 'application/json',
                },
            }),
        });
        if (!geminiRes.ok) {
            const errText = await geminiRes.text().catch(() => '');
            return res.status(502).json({
                success: false,
                error: `Gemini analysis failed (${geminiRes.status}): ${errText.slice(0, 140)}`,
            });
        }
        const geminiJson = await geminiRes.json();
        const rawText = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text || '';
        if (!rawText) {
            return res.status(502).json({
                success: false,
                error: 'No analysis returned from Gemini. Please try a clearer image or PDF.',
            });
        }
        const cleaned = rawText
            .replace(/^```json\s*/i, '')
            .replace(/^```\s*/i, '')
            .replace(/```$/i, '')
            .trim();
        const parsed = JSON.parse(cleaned);
        if (!parsed.isMedicalReport) {
            return res.status(200).json({
                success: true,
                isMedicalReport: false,
                rejectionReason: parsed.rejectionReason ||
                    'This file does not appear to be a valid medical or lab report. Please upload a diagnostic report, lab result, or prescription.',
            });
        }
        const biomarkers = Array.isArray(parsed.biomarkers)
            ? parsed.biomarkers.map((b, idx) => ({
                id: b.id || `bio_${idx + 1}`,
                name: String(b.name || 'Finding'),
                value: typeof b.value === 'number' ? b.value : parseFloat(String(b.value ?? '0')) || 0,
                unit: String(b.unit ?? ''),
                referenceRange: String(b.referenceRange ?? b.normalRange ?? 'N/A'),
                status: b.status === 'optimal' ||
                    b.status === 'normal' ||
                    b.status === 'borderline' ||
                    b.status === 'attention'
                    ? b.status
                    : 'normal',
                category: String(b.category || 'Clinical'),
                insight: String(b.insight ?? b.clinicalExplanation ?? ''),
            }))
            : [];
        const reportToSave = {
            id: `report_${Date.now()}`,
            title: String(parsed.title || fileName || 'Medical & Lab Report'),
            date: String(parsed.date || new Date().toLocaleDateString()),
            labName: String(parsed.labName || 'Uploaded Report'),
            fileName,
            summary: String(parsed.summary || parsed.coachRecommendation || ''),
            biomarkers,
            coachRecommendation: String(parsed.coachRecommendation ||
                'Review these findings with your healthcare provider for personalized medical guidance.'),
        };
        const savedReport = await labReportStore.saveReport(authUser.id, reportToSave, fileName);
        return res.status(200).json({
            success: true,
            isMedicalReport: true,
            report: savedReport,
        });
    }
    catch (err) {
        console.error('[LabReportRoutes] Analyze error:', err);
        return res.status(500).json({
            success: false,
            error: err?.message || 'Failed to analyze lab report.',
        });
    }
});
/**
 * GET /api/lab-reports
 * Returns all stored medical/lab reports for the authenticated user.
 */
exports.labReportRouter.get('/', async (req, res) => {
    try {
        const authUser = req.user;
        if (!authUser?.id) {
            return res.status(401).json({ success: false, error: 'Unauthorized' });
        }
        const reports = await labReportStore.getReportsForUser(authUser.id);
        return res.json({ success: true, reports });
    }
    catch (err) {
        console.error('[LabReportRoutes] List error:', err);
        return res.status(500).json({
            success: false,
            error: err?.message || 'Failed to load lab reports.',
        });
    }
});
/**
 * DELETE /api/lab-reports/:id
 * Deletes a stored lab report owned by the authenticated user.
 */
exports.labReportRouter.delete('/:id', async (req, res) => {
    try {
        const authUser = req.user;
        if (!authUser?.id) {
            return res.status(401).json({ success: false, error: 'Unauthorized' });
        }
        const reportId = String(req.params.id || '');
        const deleted = await labReportStore.deleteReport(authUser.id, reportId);
        return res.json({ success: true, deleted });
    }
    catch (err) {
        console.error('[LabReportRoutes] Delete error:', err);
        return res.status(500).json({
            success: false,
            error: err?.message || 'Failed to delete lab report.',
        });
    }
});
