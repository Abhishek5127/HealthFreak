import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { LabReport, BiomarkerResult } from '../types';
import { fetchWithAuth, getAccessToken, getAuthHeaders } from './apiClient';
import { getBackendBaseUrl } from './aiChatService';

const LOCAL_LAB_REPORTS_KEY = 'HEALTHFREAK_SAVED_LAB_REPORTS_V1';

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

async function readFileAsBase64(fileUri: string): Promise<string> {
  if (Platform.OS === 'web') {
    const resp = await fetch(fileUri);
    const blob = await resp.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = String(reader.result || '');
        resolve(result.includes(',') ? result.split(',')[1] : result);
      };
      reader.onerror = () => reject(new Error('Failed to read file on web.'));
      reader.readAsDataURL(blob);
    });
  }

  return FileSystem.readAsStringAsync(fileUri, {
    encoding: FileSystem.EncodingType.Base64,
  });
}

export class LabReportService {
  private static async saveLocally(report: LabReport): Promise<void> {
    try {
      const raw = await AsyncStorage.getItem(LOCAL_LAB_REPORTS_KEY);
      const existing: LabReport[] = raw ? JSON.parse(raw) : [];
      const next = [report, ...(Array.isArray(existing) ? existing.filter((r) => r.id !== report.id) : [])].slice(0, 10);
      await AsyncStorage.setItem(LOCAL_LAB_REPORTS_KEY, JSON.stringify(next));
    } catch {}
  }

  public static async getLocalReports(): Promise<LabReport[]> {
    try {
      const raw = await AsyncStorage.getItem(LOCAL_LAB_REPORTS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  /**
   * Fetches previously analyzed & stored medical/lab reports (DB + local cache).
   */
  public static async fetchSavedReports(): Promise<LabReport[]> {
    const local = await this.getLocalReports();
    try {
      const backendBase = getBackendBaseUrl();
      const res = await fetchWithAuth(`${backendBase}/api/lab-reports`, {
        method: 'GET',
      });
      if (!res.ok) return local;
      const json = await res.json();
      const remote: LabReport[] = Array.isArray(json?.reports) ? json.reports : [];
      const merged = [...remote];
      for (const loc of local) {
        if (!merged.some((r) => r.id === loc.id)) {
          merged.push(loc);
        }
      }
      return merged;
    } catch (err) {
      console.warn('[LabReportService] fetchSavedReports note:', err);
      return local;
    }
  }

  /**
   * Uploads report to the backend -> Gemini Vision -> PostgreSQL/Supabase DB.
   * Falls back to direct Gemini Vision only if backend is unreachable.
   */
  public static async analyzeReport(
    fileUri: string,
    fileName: string,
    mimeType?: string
  ): Promise<LabReportAnalysisResponse> {
    const resolvedMime = getMimeType(fileName, mimeType);
    const backendBase = getBackendBaseUrl();

    // 1. Primary Path: Backend -> Gemini Vision -> Database persistence
    try {
      if (Platform.OS !== 'web') {
        const token = await getAccessToken();
        if (token) {
          const uploadRes = await FileSystem.uploadAsync(
            `${backendBase}/api/lab-reports/analyze`,
            fileUri,
            {
              httpMethod: 'POST',
              uploadType: FileSystem.FileSystemUploadType.MULTIPART,
              fieldName: 'report',
              mimeType: resolvedMime,
              headers: await getAuthHeaders(),
            }
          );

          if (uploadRes.status >= 200 && uploadRes.status < 300) {
            const parsed = JSON.parse(uploadRes.body);
            if (parsed.success) {
              if (parsed.isMedicalReport && parsed.report) {
                await this.saveLocally(parsed.report);
              }
              return {
                isMedicalReport: Boolean(parsed.isMedicalReport),
                rejectionReason: parsed.rejectionReason,
                report: parsed.report,
              };
            }
          }
        }
      } else {
        // Web: read base64 via FileReader and send via authenticated JSON endpoint
        const base64Data = await readFileAsBase64(fileUri);

        const backendRes = await fetchWithAuth(`${backendBase}/api/lab-reports/analyze`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ base64Data, mimeType: resolvedMime, fileName }),
        });

        if (backendRes.ok) {
          const parsed = await backendRes.json();
          if (parsed.success) {
            if (parsed.isMedicalReport && parsed.report) {
              await this.saveLocally(parsed.report);
            }
            return {
              isMedicalReport: Boolean(parsed.isMedicalReport),
              rejectionReason: parsed.rejectionReason,
              report: parsed.report,
            };
          }
        }
      }
    } catch (backendErr) {
      console.warn('[LabReportService] Backend upload fallback to direct Gemini:', backendErr);
    }

    // 2. Fallback Path: Direct Gemini Vision (without DB persistence if offline)
    if (!GEMINI_API_KEY) {
      throw new Error('Unable to reach server and Gemini API key is not configured.');
    }

    const base64Data = await readFileAsBase64(fileUri);

    const prompt = `You are a clinical medical document validator and lab report analyzer.
Inspect the attached file carefully.

STEP 1 — STRICT DOCUMENT VALIDATION:
Determine if this file is genuinely a medical, diagnostic, clinical, or health report (for example: blood test, CBC, lipid panel, HbA1c, thyroid, liver/kidney function, urinalysis, radiology/X-ray/MRI/CT/ultrasound report, pathology report, or doctor's clinical prescription/summary).
If it is NOT a medical/health report (for example: a payment/UPI screenshot, bank receipt, invoice, selfie, chat screenshot, meme, random photo, food photo, or unrelated document), you MUST set "isMedicalReport": false and explain clearly in "rejectionReason" what the image actually appears to be. Do NOT invent or fabricate any biomarkers.

STEP 2 — IF VALID MEDICAL REPORT ("isMedicalReport": true):
Extract the actual values visible in the report into JSON:
{
  "isMedicalReport": true,
  "title": "Short descriptive report title",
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
  "rejectionReason": "Clear 1-2 sentence explanation."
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
    const rawText: string = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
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
          referenceRange: String(b.referenceRange ?? b.normalRange ?? 'N/A'),
          status:
            b.status === 'optimal' ||
            b.status === 'normal' ||
            b.status === 'borderline' ||
            b.status === 'attention'
              ? b.status
              : 'normal',
          category: String(b.category || 'Clinical'),
          insight: String(b.insight ?? b.clinicalExplanation ?? ''),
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

    await this.saveLocally(report);

    return {
      isMedicalReport: true,
      report,
    };
  }
}
