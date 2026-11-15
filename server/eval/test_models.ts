import dotenv from 'dotenv';
dotenv.config({ path: 'server/.env' });
import { GoogleGenAI } from '@google/genai';

async function test() {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  const ai = new GoogleGenAI({ apiKey });
  const candidates = [
    'gemini-3.8-flash',
    'gemini-2.5-flash-lite',
    'gemini-3.5-flash-lite',
    'gemini-1.5-flash',
    'gemini-2.0-flash',
  ];

  for (const m of candidates) {
    try {
      const start = Date.now();
      const res = await ai.models.generateContent({
        model: m,
        contents: [{ role: 'user', parts: [{ text: 'Say OK' }] }],
      });
      console.log(`Model ${m}: SUCCESS in ${Date.now() - start}ms -> "${res.text?.trim()}"`);
    } catch (e: any) {
      console.log(`Model ${m}: FAILED -> ${e.message?.slice(0, 100)}`);
    }
  }
}

test();
