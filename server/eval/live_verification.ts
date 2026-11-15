import dotenv from 'dotenv';
dotenv.config({ path: 'server/.env' });
process.env.NODE_ENV = 'test';
import fs from 'fs';
import path from 'path';
import http from 'http';
import { app } from '../src/index.js';
import { SentenceLimiter } from '../src/coach/promptFragments.js';

interface TurnResult {
  turnIndex: number;
  userMessage: string;
  coachReply: string;
  ttftMs: number;
  totalLatencyMs: number;
  sentenceCount: number;
  hasGreetingOnTurn2Plus: boolean;
  rawDeltas: string[];
}

interface ScriptedConvo {
  language: 'en' | 'hinglish' | 'hi';
  userName: string;
  turns: string[];
}

const CONVOS: ScriptedConvo[] = [
  {
    language: 'en',
    userName: 'Karan',
    turns: [
      'Hi Coach Mack, I need a quick 10 minute mobility workout for my tight hips.',
      'Can you give me the exact sets and reps for those two movements?',
      'Thanks! What should I have for a light post-workout snack with under 200 calories?',
    ],
  },
  {
    language: 'hinglish',
    userName: 'Priya',
    turns: [
      'Namaste Coach Mack! Kal sham ko bohot acidity hui thi, kya karu?',
      'Kya main dahi-chawal kha sakti hu lunch me?',
      'Theek hai, sham ke exercise me 15 minute walk kaisa rahega?',
    ],
  },
  {
    language: 'hi',
    userName: 'Aman',
    turns: [
      'नमस्ते कोच, मुझे वज़न कम करने के लिए आज का रूटीन बताइए।',
      'इसके साथ खाने में क्या बदलाव करूँ?',
      'क्या रात को गर्म पानी पीना फायदेमंद रहेगा?',
    ],
  },
];

async function runStreamingTurn(
  baseUrl: string,
  userName: string,
  userMessage: string,
  history: Array<{ role: string; content: string }>,
  turnIndex: number
): Promise<TurnResult> {
  const url = `${baseUrl}/api/voice/chat/stream`;
  const startTime = Date.now();
  let ttftMs = 0;
  let fullReply = '';
  const rawDeltas: string[] = [];

  const payload = JSON.stringify({
    message: userMessage,
    userId: 'usr_synthetic_alex',
    userName,
    history,
    sessionId: `live_eval_${userName.toLowerCase()}`,
  });

  return new Promise<TurnResult>((resolve, reject) => {
    const req = http.request(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
      },
      (res) => {
        let buffer = '';
        res.on('data', (chunk) => {
          buffer += chunk.toString();
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            if (line.startsWith('data: ')) {
              try {
                const data = JSON.parse(line.slice(6));
                if (data.delta) {
                  if (ttftMs === 0) {
                    ttftMs = Date.now() - startTime;
                  }
                  rawDeltas.push(data.delta);
                  fullReply += data.delta;
                }
              } catch {}
            }
          }
        });

        res.on('end', () => {
          const totalLatencyMs = Date.now() - startTime;
          const sentenceCount = SentenceLimiter.countSentences(fullReply);

          // Check if turn 2+ contains greetings
          const lower = fullReply.toLowerCase();
          const hasGreeting =
            lower.startsWith('hello') ||
            lower.startsWith('namaste') ||
            lower.startsWith('hi ') ||
            lower.startsWith('good morning') ||
            lower.startsWith('नमस्ते');

          const hasGreetingOnTurn2Plus = turnIndex > 1 && hasGreeting;

          resolve({
            turnIndex,
            userMessage,
            coachReply: fullReply.trim(),
            ttftMs: ttftMs || totalLatencyMs,
            totalLatencyMs,
            sentenceCount,
            hasGreetingOnTurn2Plus,
            rawDeltas,
          });
        });
      }
    );

    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

export async function runLiveVerification() {
  console.log('Starting ephemeral server for live verification...');
  const server = app.listen(0);
  const address = server.address() as any;
  const baseUrl = `http://localhost:${address.port}`;
  console.log(`Ephemeral test server running at: ${baseUrl}`);

  const allConversations: any[] = [];

  try {
    for (const convo of CONVOS) {
      console.log(`\n======================================================`);
      console.log(`  RUNNING SCRIPTED CONVERSATION: ${convo.language.toUpperCase()} (${convo.userName})`);
      console.log(`======================================================`);

      const history: Array<{ role: string; content: string }> = [];
      const turns: TurnResult[] = [];

      for (let i = 0; i < convo.turns.length; i++) {
        const turnIndex = i + 1;
        const userMsg = convo.turns[i];
        console.log(`\n[T${turnIndex}] User: "${userMsg}"`);

        const result = await runStreamingTurn(baseUrl, convo.userName, userMsg, history, turnIndex);
        console.log(`[T${turnIndex}] TTFT: ${result.ttftMs}ms | Latency: ${result.totalLatencyMs}ms | Sentences: ${result.sentenceCount}`);
        console.log(`       Coach: "${result.coachReply}"`);

        if (result.hasGreetingOnTurn2Plus) {
          console.warn(`       ⚠️ Flagged duplicate greeting on turn ${turnIndex}!`);
        }

        turns.push(result);
        history.push({ role: 'user', content: userMsg });
        history.push({ role: 'assistant', content: result.coachReply });

        // Throttle 3s between turns
        await new Promise((r) => setTimeout(r, 3000));
      }

      allConversations.push({
        language: convo.language,
        userName: convo.userName,
        turns,
      });
    }

    // Save transcripts
    const evalDir = path.resolve(process.cwd(), 'server', 'eval_runs');
    if (!fs.existsSync(evalDir)) fs.mkdirSync(evalDir, { recursive: true });
    const savePath = path.join(evalDir, 'live_chat_transcripts.json');
    fs.writeFileSync(savePath, JSON.stringify(allConversations, null, 2), 'utf-8');
    console.log(`\nLive chat transcripts saved to: ${savePath}`);

  } finally {
    server.close();
    console.log('Ephemeral test server closed.');
  }
}

if (process.argv[1] && process.argv[1].includes('live_verification')) {
  runLiveVerification()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Live verification failed:', err);
      process.exit(1);
    });
}
