import * as FileSystem from 'expo-file-system/legacy';
import { LabReport, BiomarkerResult } from '../types';

export interface LabReportAnalysisResponse {
  isMedicalReport: boolean;
  rejectionReason?: string;
  report?: LabReport;
}

const GEMINI_API_KEY = process.env.EXPO_PUBLIC_GEMINI_API_KEY || '';
const GEMINI_MODEL = process.env.EXPO_PUBLIC_GEMINI_MODEL || 'gemini-2.0-flash';

function getMimeType(fileName: string, mimeType?: string): string {
  if (mimeType && mimeType.trim().length > 0) return mimeType;
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

export class LabReportService {
  /**
   * Analyzes an uploaded medical/lab report (PDF or image) using Gemini Vision.
   * Strictly rejects non-medical files (e.g., payment screenshots, selfies, receipts).
   */
  public static async analyzeReport(
    fileUri: string,
    fileName: string,
    mimeType?: string
  ): Promise<LabReportAnalysisResponse> {
    if (!GEMINI_API_KEY) {
      throw new Error('Gemini API key is not configured. Please check EXPO_PUBLIC_GEMINI_API_KEY.');
    }

    const base64Data = await FileSystem.readAsStringAsync(fileUri, {
      encoding: FileSystem.EncodingType.Base64,
    });

    const resolvedMime = getMimeType(fileName, mimeType);

    const prompt = `You are a clinical medical document validator and lab report analyzer.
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
  "coachRecommendation": "2-3 concise, practical wellness/follow-up sentences based ONLY on the actual findings in this report. Always remind the user to consult their physician for medical decisions.",
  "biomarkers": [
    {
      "id": "bio_1",
      "name": "Test/Marker or Finding Name",
      "value": "Measured value or finding",
      "unit": "Unit (or empty string if qualitative)",
      "normalRange": "Reference range if shown, else N/A",
      "status": "optimal" | "normal" | "borderline" | "attention",
      "category": "e.g. Metabolic, Thyroid, Lipid, Hematology, Imaging, Clinical",
      "clinicalExplanation": "1-2 sentence plain-English explanation of this specific result."
    }
  ]
}

If "isMedicalReport": false, return ONLY:
{
  "isMedicalReport": false,
  "rejectionReason": "Clear 1-2 sentence explanation (e.g. 'This appears to be a payment screenshot rather than a medical or lab report. Please upload a valid diagnostic or health report.')"
}

Return ONLY valid JSON with no markdown fences.`;

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(
      GEMINI_API_KEY
    )}`;

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              {
                inlineData: {
                  mimeType: resolvedMime,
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

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`Report analysis failed (${response.status}): ${errText.slice(0, 140)}`);
    }

    const json = await response.json();
    const rawText: string =
      json?.candidates?.[0]?.content?.parts?.[0]?.text || '';

    if (!rawText) {
      throw new Error('No analysis returned from AI. Please try a clearer image or PDF.');
    }

    const cleaned = rawText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```$/i, '')
      .trim();

    const parsed = JSON.parse(cleaned);

    if (!parsed.isMedicalReport) {
      return {
        isMedicalReport: false,
        rejectionReason:
          parsed.rejectionReason ||
          'This file does not appear to be a valid medical or lab report. Please upload a diagnostic report, lab result, or prescription.',
      };
    }

    const biomarkers: BiomarkerResult[] = Array.isArray(parsed.biomarkers)
      ? parsed.biomarkers.map((b: any, idx: number) => ({
          id: b.id || `bio_${idx + 1}`,
          name: String(b.name || 'Finding'),
          value: typeof b.value === 'number' ? b.value : parseFloat(String(b.value ?? '0')) || 0,
          unit: String(b.unit ?? ''),
          referenceRange: String(b.normalRange ?? b.referenceRange ?? 'N/A'),
          status:
            b.status === 'optimal' ||
            b.status === 'normal' ||
            b.status === 'borderline' ||
            b.status === 'attention'
              ? b.status
              : 'normal',
          category: String(b.category || 'Clinical'),
          insight: String(b.clinicalExplanation ?? b.insight ?? ''),
        }))
      : [];

    const report: LabReport = {
      id: `report_${Date.now()}`,
      title: String(parsed.title || fileName || 'Medical & Lab Report'),
      date: String(parsed.date || new Date().toLocaleDateString()),
      labName: String(parsed.labName || 'Uploaded Report'),
      summary: String(parsed.summary || parsed.coachRecommendation || ''),
      biomarkers,
      coachRecommendation: String(
        parsed.coachRecommendation ||
          'Review these findings with your healthcare provider for personalized medical guidance.'
      ),
    };

    return {
      isMedicalReport: true,
      report,
    };
  }
}
