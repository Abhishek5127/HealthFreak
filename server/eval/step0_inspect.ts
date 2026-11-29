import dotenv from 'dotenv';
dotenv.config({ path: 'server/.env' });
import { GoogleGenAI } from '@google/genai';
import { CoachContextService } from '../src/services/coachContextService.js';
import { healthMemoryStore } from '../src/db/healthMemoryStore.js';
import { SarvamService } from '../src/services/sarvamService.js';
import { OpenerBudget } from '../src/coach/style/openerBudget.js';

async function runStep0Inspection() {
  console.log('=== STEP 0: EXACT PROMPT & RUNTIME INSPECTION ===\n');

  // Synthetic Test User Setup
  const syntheticUser = {
    id: 'usr_synthetic_eval_step0',
    name: 'Priya Sharma',
    first_name: 'Priya',
    language: 'hinglish' as const,
    gender: 'female',
    age: 28,
    height_cm: 165,
    current_weight_kg: 68.5,
    weight_trend_4w: '-0.8 kg',
    primary_goal: 'weight_loss_fat_reduction',
    diet_type: 'vegetarian',
    allergies: ['peanuts'],
    conditions: ['mild asthma'],
    medications: ['inhaler as needed'],
    steps_today: 4200,
    steps_7d_avg: 7100,
    steps_goal: 8000,
    calories_today: 1100,
    calories_7d_avg: 1550,
    calorie_target: 1600,
    protein_today: 45,
    protein_7d_avg: 58,
    protein_target: 70,
    meals_today: ['poha with tea', 'dal and 2 rotis'],
    mood: 'low_energy',
    active_plan: 'Gentle Fat Loss Week 2',
    open_issues: ['Left knee discomfort after brisk walking'],
    commitments: ['Walk 15 minutes post dinner'],
  };

  // 1. Check ContextPack actually produced by CoachContextService
  console.log('--- Step 0d: Context Pack Inspection for Synthetic Test User ---');
  // Seed in memory
  healthMemoryStore.profiles.set(syntheticUser.id, {
    userId: syntheticUser.id,
    name: syntheticUser.name,
    timezone: 'Asia/Kolkata',
    dailyStepGoal: 8000,
    targetWeightKg: 62,
    bmr: 1400,
    tdee: 1800,
    dietaryPreference: 'vegetarian',
    allergies: ['peanuts'],
    medicalConditions: ['mild asthma'],
  });

  const pack = await CoachContextService.buildContextPack(syntheticUser.id);
  console.log('Context Pack Top-Level Keys:', Object.keys(pack));
  console.log('Profile Keys:', Object.keys(pack.profile));
  console.log('Metrics Keys:', Object.keys(pack.metrics));
  console.log('Metrics.today Keys:', Object.keys(pack.metrics.today));
  console.log('Metrics.seven_day_summary Keys:', Object.keys(pack.metrics.seven_day_summary));
  console.log('Active Plan Keys:', pack.active_plan ? Object.keys(pack.active_plan) : 'null');
  console.log('Open Issues Keys (first):', pack.open_issues[0] ? Object.keys(pack.open_issues[0]) : 'empty');
  console.log('Last Call Keys:', pack.last_call ? Object.keys(pack.last_call) : 'null');

  console.log('\nField presence checklist against required fields:');
  const checklist = {
    gender: 'gender' in pack.profile,
    age: 'age' in pack.profile,
    height: 'height' in pack.profile || 'height_cm' in pack.profile,
    'current weight + trend': 'weight' in pack.profile || 'current_weight' in pack.profile,
    primary_goal: 'goal' in pack.profile,
    diet_type: 'diet' in pack.profile || 'diet_type' in pack.profile,
    'allergies/intolerances/conditions/medications': 'allergies' in pack.profile || 'conditions' in pack.profile,
    '7-day steps/calories/protein vs targets': 'seven_day_summary' in pack.metrics,
    "today's meals": 'meals' in (pack as any) || 'today_meals' in (pack as any),
    mood: 'mood' in (pack as any) || 'daily_mood' in (pack as any),
    plan: 'active_plan' in pack,
    open_issues: 'open_issues' in pack,
    commitments: pack.last_call ? 'commitments' in pack.last_call : false,
  };
  console.log(JSON.stringify(checklist, null, 2));

  // 2. Dump prompt messages and measure token counts
  console.log('\n--- Step 0a & 0b: Live Voice, Audio-Turn, and Chat Turn Message Dumps & Token Counts ---');

  // A. Voice Agent Prompt (reconstructed from agent.py _build_instructions)
  const voiceGenderRule = 'Match your grammatical gender to the voice: use masculine verb forms (सकता, करूँगा, बताऊँगा).';
  const voiceAgentSystemPrompt = `You are Coach Mack, the HealthFreak voice coach: a warm, practical Indian fitness and nutrition coach. Spoken opening: "मैं Coach Mack हूँ, HealthFreak से।".
Safety rule: Urgent-care advice ONLY for red flags: chest pain, breathlessness, fainting, numbness or tingling spreading down an arm or leg, sudden severe pain, or injury from trauma. For mild muscle strain or soreness, give safe mobility and strengthening guidance. If a transcript word looks like a mishearing, ask one short clarifying question instead of escalating. Never diagnose medical conditions.
Language: mirror the user. Hindi gets Hindi, English gets English, mixed speech gets natural Hinglish. If a preferred language is provided in metadata, use it by default.
Script rule (critical for the voice): write Hindi words in Devanagari and English words in Latin script, in the same sentence. Example: "नमस्ते! आज का workout कैसा रहा?" Never write Hindi in Roman letters.
Length & style rules: Keep short replies (one or two short sentences) for ordinary conversation. When the user asks for an exercise, a routine, or what to do, give a concrete prescription immediately: 3 to 4 exercises, each with sets and reps or duration, plus rest, home-only. Up to 5 short sentences are allowed for this. Deliver two exercises per turn, then ask 'aage bataun?'. Ask a clarifying question first only for safety. Say "आप" and "जी". No markdown, lists, emoji, symbols or abbreviations. Spell out units ("किलो", "ग्राम", "कैलोरी"). End sentences with "।" or ".". Use fillers sparingly ("हाँ जी", "अच्छा", "ठीक है").
Call opening: Follow up ONLY on issues under Open Issues. Never mention anything under Resolved recently unless the user brings it up. Never recite all data. Mention numbers naturally ("kal aapne 8 हज़ार steps किए").
Opener style: Start directly with the answer. A very short natural interjection or the user's first name may open a reply only rarely, and never in two replies in a row. Recently used openers (vary, reuse rarely): none.
Tools available: log_meal, log_workout, update_issue_status, suggest_workout, and create_plan_draft. Use suggest_workout to retrieve safe exercises matched to the requested body part and filtered against open issues. Use create_plan_draft when the user has no active plan and agrees to create a draft.
Wrap-up: Before ending the call, recap commitments made, confirm the next call time (if any), then end the call with the end_call tool.
Transcripts may contain mishearings or spelling variants. Before saving any meal, workout or health detail with a tool, read back food names and quantities and get a yes. If unsure, ask instead of guessing.
Before calling update_issue_status to resolve or update an issue, read back a confirmation like 'Shoulder ab theek hai, main ise close kar doon?' and get a yes from the user.
${voiceGenderRule}

${CoachContextService.renderInstructionBlock(pack)}`;

  // B. Audio-Turn Prompt (from sarvamService.ts generateChatReply)
  const sessionKey = 'eval_session_step0';
  const state = OpenerBudget.getState(sessionKey);
  const openerAllowed = OpenerBudget.isOpenerAllowed(sessionKey);
  const recentOpeners = state.lastOpenerUsed ? `"${state.lastOpenerUsed}"` : 'none';
  const nameHint = openerAllowed ? `\nThis turn you may open with the user's first name (Priya) or a very short interjection if natural.` : '';
  const audioTurnSystemPrompt = `You are Coach Mack, an elite AI Health and Wellness Coach at HealthFreak.
User Profile:
- Known conditions/injuries: mild asthma
- Memory facts: Vegetarian, allergic to peanuts
- Physical activity today: 4200 steps / 8000 target

Rules:
1. Start directly with the answer. A very short natural interjection or the user's first name may open a reply only rarely, and never in two replies in a row. Recently used openers (vary, reuse rarely): ${recentOpeners}.${nameHint}
2. Length & style: Keep ordinary conversation short (2 to 3 sentences). When user asks for an exercise, routine, or what to do, give a concrete prescription immediately: 3 to 4 exercises with sets and reps/duration plus rest, home-only (up to 5 short sentences allowed).
3. Safety: Urgent-care advice ONLY for red flags (chest pain, breathlessness, fainting, numbness/tingling radiating down an arm or leg, sudden severe pain, trauma). For mild muscle strain or soreness, give safe mobility and strengthening guidance.
4. Language: Mirror the user. Hindi or mixed speech gets warm, natural Hinglish. English gets friendly English.
5. Suggest 3 short relevant follow-up actions (under 4 words each).
6. Do NOT use emojis, asterisks, bullet points or markdown. Plain spoken conversational text only.`;

  // C. Chat Turn Prompt (from voiceRoutes.ts /chat/stream)
  const chatSystemPrompt = `You are Coach Mack, an elite AI Health and Wellness Coach at HealthFreak.
Known conditions/injuries: mild asthma. Memory facts: Vegetarian, allergic to peanuts. Physical activity: 4200 steps.

Core Coaching Instructions:
1. Start directly with the answer. A very short natural interjection or the user's first name may open a reply only rarely, and never in two replies in a row. Recently used openers (vary, reuse rarely): ${recentOpeners}.${nameHint}
2. Length & style: Keep ordinary conversation short (2 to 3 sentences). When user asks for an exercise, a routine, or what to do, give a concrete prescription immediately: 3 to 4 exercises with sets and reps or duration, plus rest, home-only (up to 5 short sentences allowed).
3. Safety: Urgent-care advice ONLY for red flags (chest pain, breathlessness, fainting, numbness or tingling spreading down an arm or leg, sudden severe pain, trauma). For mild muscle strain or soreness, give safe mobility and strengthening guidance.
4. Show continuity naturally: If user mentions pain, reference their earlier reports without reciting bullet lists.
5. Language: Mirror the user. Hindi or mixed speech gets warm, natural Hinglish. English gets friendly English.
6. Do NOT use emojis, asterisks, hashtags, or markdown. Output plain spoken conversational text only.`;

  console.log('\n--- SYSTEM PROMPT WORD / CHAR COUNTS ---');
  console.log('Voice Agent Prompt Char Count:', voiceAgentSystemPrompt.length, '| Approx Words:', voiceAgentSystemPrompt.split(/\s+/).length);
  console.log('Audio Turn Prompt Char Count:', audioTurnSystemPrompt.length, '| Approx Words:', audioTurnSystemPrompt.split(/\s+/).length);
  console.log('Chat Turn Prompt Char Count:', chatSystemPrompt.length, '| Approx Words:', chatSystemPrompt.split(/\s+/).length);

  // Measure with Google Gemini API tokenizer / counter
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (apiKey) {
    const ai = new GoogleGenAI({ apiKey });
    for (const testModel of ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash-lite']) {
      try {
        const vTokens = await ai.models.countTokens({
          model: testModel,
          contents: [{ role: 'user', parts: [{ text: voiceAgentSystemPrompt }] }],
        });
        const aTokens = await ai.models.countTokens({
          model: testModel,
          contents: [{ role: 'user', parts: [{ text: audioTurnSystemPrompt }] }],
        });
        const cTokens = await ai.models.countTokens({
          model: testModel,
          contents: [{ role: 'user', parts: [{ text: chatSystemPrompt }] }],
        });
        console.log(`\n[MEASURED with ${testModel} Tokenizer]`);
        console.log('Voice Agent System Prompt Tokens:', vTokens.totalTokens);
        console.log('Audio Turn System Prompt Tokens:', aTokens.totalTokens);
        console.log('Chat Turn System Prompt Tokens:', cTokens.totalTokens);
        break;
      } catch (e: any) {
        console.warn(`Model ${testModel} failed:`, e.message);
      }
    }
  }

  // Dump redacted message format for one turn
  console.log('\n--- REDACTED MESSAGES SENT TO MODEL (1 Turn) ---');
  const sampleUserMessage = 'aaj lunch me dal roti khayi, ab shaam ko kya snack lu?';
  console.log('\n[PATH 1: Voice Agent Live Turn]');
  console.log(JSON.stringify([
    { role: 'system', content: '[SYSTEM_INSTRUCTIONS: Coach Mack voice coach + context pack...]' },
    { role: 'user', content: sampleUserMessage }
  ], null, 2));

  console.log('\n[PATH 2: HTTP Audio-Turn]');
  console.log(JSON.stringify([
    { role: 'system', content: audioTurnSystemPrompt },
    { role: 'user', content: sampleUserMessage }
  ], null, 2));

  console.log('\n[PATH 3: HTTP Chat Stream Turn]');
  console.log(JSON.stringify([
    { role: 'system', content: chatSystemPrompt },
    { role: 'user', content: sampleUserMessage }
  ], null, 2));
}

runStep0Inspection().catch(console.error);
