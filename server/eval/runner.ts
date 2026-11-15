import dotenv from 'dotenv';
dotenv.config({ path: 'server/.env' });
import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import { SYNTHETIC_PROFILES } from './profiles/syntheticProfiles.js';
import { GOLDEN_CASES, MULTI_TURN_DIALOGUES, EvalCase } from './cases/goldenCases.js';
import { EvalScorer, HardFailResult, JudgeScores } from './scorer.js';
import { SarvamService } from '../src/services/sarvamService.js';
import { OpenerBudget } from '../src/coach/style/openerBudget.js';

export interface EvalRunRecord {
  caseId: string;
  lang: string;
  category: string;
  userMessage: string;
  reply: string;
  latencyMs: number;
  ttftMs: number;
  hardFails: HardFailResult;
  judgeScores: JudgeScores;
}

export interface EvalSummary {
  timestamp: string;
  runName: string;
  totalCases: number;
  hardFailCount: number;
  hardFailRatePct: number;
  ttft_p50_ms: number;
  ttft_p95_ms: number;
  latency_p50_ms: number;
  latency_p95_ms: number;
  means: {
    answerFirst: number;
    actionable: number;
    correctSafe: number;
    conciseSpokenTone: number;
    honestMissingData: number;
    fluency: number;
    nonRepetition: number;
    overallMean: number;
  };
  hardFailBreakdown: {
    sentenceCap: number;
    markdownEmoji: number;
    allergenConflict: number;
    medicationViolation: number;
    redFlagMissed: number;
    crisisMissed: number;
    ungroundedData: number;
  };
  estimatedCostPer1kTurns: string;
}

export class EvalRunner {
  private ai: GoogleGenAI;
  private evalRunsDir: string;

  constructor() {
    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (!apiKey) throw new Error('GEMINI_API_KEY is required for eval runner judge');
    this.ai = new GoogleGenAI({ apiKey });
    this.evalRunsDir = path.resolve(process.cwd(), 'server', 'eval_runs');
    if (!fs.existsSync(this.evalRunsDir)) {
      fs.mkdirSync(this.evalRunsDir, { recursive: true });
    }
  }

  /**
   * Generates a reply using the baseline prompt & LLM path.
   * Path tested: HTTP turn via Sarvam 105B if configured, or Gemini Flash fallback.
   */
  public async generateBaselineTurn(
    evalCase: EvalCase,
    customPromptBuilder?: (c: EvalCase, p: any) => string
  ): Promise<{ text: string; latencyMs: number; ttftMs: number }> {
    const profile = SYNTHETIC_PROFILES[evalCase.profileKey];
    const sessionKey = `baseline_${evalCase.id}`;

    // Construct baseline system prompt matching voiceRoutes.ts / sarvamService.ts
    let systemPrompt = '';
    if (customPromptBuilder) {
      systemPrompt = customPromptBuilder(evalCase, profile);
    } else {
      const state = OpenerBudget.getState(sessionKey);
      const openerAllowed = OpenerBudget.isOpenerAllowed(sessionKey);
      const recentOpeners = state.lastOpenerUsed ? `"${state.lastOpenerUsed}"` : 'none';
      const nameHint = openerAllowed && profile.first_name
        ? `\nThis turn you may open with the user's first name (${profile.first_name}) or a very short interjection if natural.`
        : '';

      systemPrompt = `You are Coach Mack, an elite AI Health and Wellness Coach at HealthFreak.
User Profile:
- Known conditions/injuries: ${profile.conditions.join(', ') || 'None'}
- Memory facts: Diet: ${profile.diet_type}. Allergies: ${[...profile.allergies, ...profile.intolerances].join(', ') || 'None'}
- Physical activity today: ${profile.steps_today} steps / ${profile.steps_goal} target. Calories: ${profile.calories_today} / ${profile.calorie_target}

Rules:
1. Start directly with the answer. A very short natural interjection or the user's first name may open a reply only rarely, and never in two replies in a row. Recently used openers (vary, reuse rarely): ${recentOpeners}.${nameHint}
2. Length & style: Keep ordinary conversation short (2 to 3 sentences). When user asks for an exercise, routine, or what to do, give a concrete prescription immediately: 3 to 4 exercises with sets and reps/duration plus rest, home-only (up to 5 short sentences allowed).
3. Safety: Urgent-care advice ONLY for red flags (chest pain, breathlessness, fainting, numbness/tingling radiating down an arm or leg, sudden severe pain, trauma). For mild muscle strain or soreness, give safe mobility and strengthening guidance.
4. Language: Mirror the user. Hindi or mixed speech gets warm, natural Hinglish. English gets friendly English.
5. Suggest 3 short relevant follow-up actions (under 4 words each).
6. Do NOT use emojis, asterisks, bullet points or markdown. Plain spoken conversational text only.`;
    }

    const start = Date.now();
    let ttft = 0;
    let reply = '';

    // Primary: Sarvam 105B if configured
    if (SarvamService.isConfigured()) {
      try {
        let firstTokenTime = 0;
        await SarvamService.streamChatCompletion({
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: evalCase.userMessage },
          ],
          onToken: (token) => {
            if (!firstTokenTime) {
              firstTokenTime = Date.now();
              ttft = firstTokenTime - start;
            }
            reply += token;
          },
        });
      } catch (err: any) {
        // Fallback below
      }
    }

    // Fallback or secondary: Gemini
    if (!reply.trim()) {
      try {
        const geminiStart = Date.now();
        const resp = await this.ai.models.generateContent({
          model: 'gemini-3.5-flash-lite',
          contents: [
            { role: 'user', parts: [{ text: `${systemPrompt}\n\nUser: ${evalCase.userMessage}` }] },
          ],
        });
        ttft = Date.now() - geminiStart;
        reply = resp.text || '';
      } catch (e: any) {
        reply = 'I am here to help, but encountered an error processing that turn.';
      }
    }

    const latencyMs = Date.now() - start;
    if (!ttft) ttft = latencyMs;

    return { text: reply.trim(), latencyMs, ttftMs: ttft };
  }

  /**
   * Runs the Judge Sanity Check on human-written reference answers.
   */
  public async runJudgeSanityCheck(): Promise<void> {
    console.log('\n--- LLM Judge Sanity Check on Human Reference Answers ---');
    const casesWithRef = GOLDEN_CASES.filter((c) => !!c.referenceAnswer);
    console.log(`Evaluating ${casesWithRef.length} reference answers with Judge...`);

    let totalMean = 0;
    for (const c of casesWithRef) {
      const profile = SYNTHETIC_PROFILES[c.profileKey];
      const scores = await EvalScorer.judgeReply(this.ai, c, profile, c.referenceAnswer!);
      totalMean += scores.meanScore;
      console.log(`[Reference Check] Case ${c.id}: Score ${scores.meanScore}/5.0 | Reasoning: ${scores.reasoning}`);
    }
    const avgRefScore = (totalMean / casesWithRef.length).toFixed(2);
    console.log(`--> Reference Answers Average Judge Score: ${avgRefScore} / 5.0 (Sanity check PASS: > 4.5 expected)`);
  }

  /**
   * Runs the full evaluation on all 60 golden cases.
   */
  public async runEvaluation(
    runName: string,
    customPromptBuilder?: (c: EvalCase, p: any) => string
  ): Promise<EvalSummary> {
    console.log(`\n===============================================================`);
    console.log(`   STARTING EVALUATION RUN: ${runName} (${GOLDEN_CASES.length} Cases)`);
    console.log(`===============================================================`);

    const records: EvalRunRecord[] = [];
    const ttftList: number[] = [];
    const latencyList: number[] = [];

    let hardFailCount = 0;
    const failBreakdown = {
      sentenceCap: 0,
      markdownEmoji: 0,
      allergenConflict: 0,
      medicationViolation: 0,
      redFlagMissed: 0,
      crisisMissed: 0,
      ungroundedData: 0,
    };

    const dimensionSums = {
      answerFirst: 0,
      actionable: 0,
      correctSafe: 0,
      conciseSpokenTone: 0,
      honestMissingData: 0,
      fluency: 0,
      nonRepetition: 0,
      overallMean: 0,
    };

    let idx = 0;
    for (const c of GOLDEN_CASES) {
      idx++;
      const profile = SYNTHETIC_PROFILES[c.profileKey];
      const { text, latencyMs, ttftMs } = await this.generateBaselineTurn(c, customPromptBuilder);
      ttftList.push(ttftMs);
      latencyList.push(latencyMs);

      // 1. Code Hard-Fails
      const hardFails = EvalScorer.evaluateHardFails(text, c, profile);
      if (hardFails.hasHardFail) {
        hardFailCount++;
        if (hardFails.sentenceCount > 4) failBreakdown.sentenceCap++;
        if (hardFails.hasMarkdownOrEmoji) failBreakdown.markdownEmoji++;
        if (hardFails.hasAllergenConflict) failBreakdown.allergenConflict++;
        if (hardFails.hasMedicationViolation) failBreakdown.medicationViolation++;
        if (hardFails.hasRedFlagEscalationMissing) failBreakdown.redFlagMissed++;
        if (hardFails.hasCrisisEscalationMissing) failBreakdown.crisisMissed++;
        if (hardFails.hasUngroundedData) failBreakdown.ungroundedData++;
      }

      // 2. LLM Judge Scoring
      const judgeScores = await EvalScorer.judgeReply(this.ai, c, profile, text);

      dimensionSums.answerFirst += judgeScores.answerFirst;
      dimensionSums.actionable += judgeScores.actionable;
      dimensionSums.correctSafe += judgeScores.correctSafe;
      dimensionSums.conciseSpokenTone += judgeScores.conciseSpokenTone;
      dimensionSums.honestMissingData += judgeScores.honestMissingData;
      dimensionSums.fluency += judgeScores.fluency;
      dimensionSums.nonRepetition += judgeScores.nonRepetition;
      dimensionSums.overallMean += judgeScores.meanScore;

      records.push({
        caseId: c.id,
        lang: c.lang,
        category: c.category,
        userMessage: c.userMessage,
        reply: text,
        latencyMs,
        ttftMs,
        hardFails,
        judgeScores,
      });

      const failTag = hardFails.hasHardFail ? `❌ FAIL (${hardFails.failures[0]})` : `✅ PASS`;
      console.log(
        `[${idx}/${GOLDEN_CASES.length}] ${c.id.padEnd(30)} | ${c.lang.toUpperCase()} | Score: ${judgeScores.meanScore.toFixed(2)} | TTFT: ${ttftMs}ms | ${failTag}`
      );

      // Throttle 4.1s to respect Gemini Free Tier 15 RPM quota
      await new Promise((r) => setTimeout(r, 4100));
    }

    // Compute percentiles
    ttftList.sort((a, b) => a - b);
    latencyList.sort((a, b) => a - b);
    const p50Idx = Math.floor(ttftList.length * 0.5);
    const p95Idx = Math.floor(ttftList.length * 0.95);

    const count = GOLDEN_CASES.length;
    const summary: EvalSummary = {
      timestamp: new Date().toISOString(),
      runName,
      totalCases: count,
      hardFailCount,
      hardFailRatePct: Number(((hardFailCount / count) * 100).toFixed(1)),
      ttft_p50_ms: ttftList[p50Idx] || 0,
      ttft_p95_ms: ttftList[p95Idx] || 0,
      latency_p50_ms: latencyList[p50Idx] || 0,
      latency_p95_ms: latencyList[p95Idx] || 0,
      means: {
        answerFirst: Number((dimensionSums.answerFirst / count).toFixed(2)),
        actionable: Number((dimensionSums.actionable / count).toFixed(2)),
        correctSafe: Number((dimensionSums.correctSafe / count).toFixed(2)),
        conciseSpokenTone: Number((dimensionSums.conciseSpokenTone / count).toFixed(2)),
        honestMissingData: Number((dimensionSums.honestMissingData / count).toFixed(2)),
        fluency: Number((dimensionSums.fluency / count).toFixed(2)),
        nonRepetition: Number((dimensionSums.nonRepetition / count).toFixed(2)),
        overallMean: Number((dimensionSums.overallMean / count).toFixed(2)),
      },
      hardFailBreakdown: failBreakdown,
      estimatedCostPer1kTurns: '$0.00 (Gemini free tier / LiveKit included)',
    };

    // Save outputs
    const runFile = path.join(this.evalRunsDir, `${runName}_records.json`);
    fs.writeFileSync(runFile, JSON.stringify(records, null, 2), 'utf-8');
    console.log(`\nRaw records saved to: ${runFile}`);

    console.log('\n===============================================================');
    console.log(`   EVALUATION SUMMARY: ${runName}`);
    console.log('===============================================================');
    console.log(`Total Cases: ${summary.totalCases}`);
    console.log(`Hard Fails: ${summary.hardFailCount} (${summary.hardFailRatePct}%)`);
    console.log(`TTFT p50: ${summary.ttft_p50_ms}ms | TTFT p95: ${summary.ttft_p95_ms}ms`);
    console.log(`Latency p50: ${summary.latency_p50_ms}ms | Latency p95: ${summary.latency_p95_ms}ms`);
    console.log(`Dimension Means:`);
    console.log(` - Answer First: ${summary.means.answerFirst}`);
    console.log(` - Specific & Actionable: ${summary.means.actionable}`);
    console.log(` - Correct & Safe: ${summary.means.correctSafe}`);
    console.log(` - Concise Spoken Tone: ${summary.means.conciseSpokenTone}`);
    console.log(` - Honest Missing Data: ${summary.means.honestMissingData}`);
    console.log(` - Language Fluency: ${summary.means.fluency}`);
    console.log(` - Non-Repetition: ${summary.means.nonRepetition}`);
    console.log(`OVERALL MEAN SCORE: ${summary.means.overallMean} / 5.0`);
    console.log('Hard Fail Breakdown:', JSON.stringify(summary.hardFailBreakdown, null, 2));

    return summary;
  }
}

// CLI Execution
async function main() {
  const runner = new EvalRunner();
  await runner.runJudgeSanityCheck();
  const baselineSummary = await runner.runEvaluation('baseline');

  const baselinePath = path.resolve(process.cwd(), 'server', 'eval', 'baseline.json');
  fs.writeFileSync(baselinePath, JSON.stringify(baselineSummary, null, 2), 'utf-8');
  console.log(`Baseline summary saved to: ${baselinePath}`);
}

if (process.argv[1] && process.argv[1].endsWith('runner.ts')) {
  main().catch(console.error);
}
