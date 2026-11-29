import dotenv from 'dotenv';
dotenv.config({ path: 'server/.env' });

async function testFetch() {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  console.log('Testing with key present:', !!apiKey);

  const models = ['gemini-3.5-flash-lite', 'gemini-3-flash', 'gemini-2.5-flash', 'gemini-2.0-flash'];
  for (const m of models) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${apiKey}`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      const start = Date.now();
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: 'Say OK' }] }] }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      const elapsed = Date.now() - start;
      const json: any = await res.json();
      if (res.ok) {
        console.log(`[${m}] 200 OK (${elapsed}ms):`, json?.candidates?.[0]?.content?.parts?.[0]?.text?.trim());
      } else {
        console.log(`[${m}] HTTP ${res.status}:`, json?.error?.message);
      }
    } catch (e: any) {
      console.log(`[${m}] ERROR:`, e.name, e.message);
    }
  }
}

testFetch();
