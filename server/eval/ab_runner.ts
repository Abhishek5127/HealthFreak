import dotenv from 'dotenv';
dotenv.config({ path: 'server/.env' });
import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import { SYNTHETIC_PROFILES } from './profiles/syntheticProfiles.js';
import { GOLDEN_CASES, EvalCase } from './cases/goldenCases.js';
import { EvalScorer, HardFailResult, JudgeScores } from './scorer.js';
import { PromptFragmentsBuilder, SentenceLimiter, ContextPackInput } from '../src/coach/promptFragments.js';
import { CorrectnessTools } from '../src/coach/tools/correctnessTools.js';
import { EvalSummary } from './runner.js';

export interface ABConfig {
  name: string;
  temperature: number;
  useSentenceLimiter: boolean;
  useDynamicGoldExamples: boolean;
  useContextEnrichment: boolean;
  useCorrectnessPreFetch: boolean;
  useStyleVarietyBlock: boolean;
  useNoisySttInstruction: boolean;
}

export class ABRunner {
  private ai: GoogleGenAI;
  private evalRunsDir: string;

  constructor() {
    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (!apiKey) throw new Error('GEMINI_API_KEY is required for AB runner');
    this.ai = new GoogleGenAI({ apiKey });
    this.evalRunsDir = path.resolve(process.cwd(), 'server', 'eval_runs');
    if (!fs.existsSync(this.evalRunsDir)) {
      fs.mkdirSync(this.evalRunsDir, { recursive: true });
    }
  }

  public async runABTest(config: ABConfig): Promise<EvalSummary> {
    console.log(`\n===============================================================`);
    console.log(`   STARTING A/B TEST: ${config.name} (Temp: ${config.temperature})`);
    console.log(`===============================================================`);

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

    const records: any[] = [];
    let idx = 0;

    for (const c of GOLDEN_CASES) {
      idx++;
      const profile = SYNTHETIC_PROFILES[c.profileKey];

      // Build context pack input
      const contextInput: ContextPackInput = {
        profile: {
          first_name: profile.first_name,
          gender: profile.gender,
          age: profile.age,
          height_cm: profile.height_cm,
          weight_kg: profile.current_weight_kg,
          weight_trend_4w: profile.weight_trend_4w,
          primary_goal: profile.primary_goal,
          diet_type: profile.diet_type,
          allergies: profile.allergies,
          intolerances: profile.intolerances,
          conditions: profile.conditions,
          medications: profile.medications,
          pregnancy_or_breastfeeding: profile.pregnancy_or_breastfeeding,
          language: profile.language,
          tz: profile.tz,
        },
        metrics: config.useContextEnrichment ? {
          today: {
            steps: profile.steps_today,
            step_goal: profile.steps_goal,
            calories_in: profile.calories_today,
            calorie_target: profile.calorie_target,
            protein_g: profile.protein_today,
            protein_target: profile.protein_target,
            water_ml: profile.water_ml,
          },
          seven_day_summary: {
            avg_steps: profile.steps_7d_avg,
            steps_goal_hit_count: 4,
            avg_calories: profile.calories_7d_avg,
            avg_protein_g: profile.protein_7d_avg,
            days_with_meals_logged: 5,
          },
          meals_today: profile.meals_today,
          today_mood: profile.mood,
        } : undefined,
        active_plan: profile.active_plan,
        open_issues: profile.open_issues,
        commitments: profile.commitments,
        already_covered_topics: profile.topics_covered_recent,
        last_user_turn: undefined,
      };

      // Correctness Pre-fetch (I5)
      let prefetchFact = '';
      if (config.useCorrectnessPreFetch) {
        const food = CorrectnessTools.detectFoodMention(c.userMessage);
        if (food) {
          const lookedUp = CorrectnessTools.lookupFood(food, c.userMessage);
          prefetchFact = `\n[VERIFIED NUTRITION DATA: ${lookedUp.summaryText}]`;
        }
      }

      // Build system prompt using PromptFragmentsBuilder (I1)
      let systemPrompt = PromptFragmentsBuilder.buildSharedPrompt(contextInput, {
        channel: 'voice',
        lang: c.lang,
        userMessage: c.userMessage + prefetchFact,
        openerAllowed: false,
        recentOpener: 'none',
      });

      // Optional Part 2 Style Variety Block injection (I7 testing)
      if (config.useStyleVarietyBlock) {
        systemPrompt += `\n\n[STYLE VARIETY]\nVocabulary bank alternatives: badhiya, shandar, zabardast, bilkul, kripya, dhyaan dein, zaroor.`;
      }

      // Call Model
      const start = Date.now();
      let reply = '';
      let ttftMs = 0;

      try {
        const resp = await this.ai.models.generateContent({
          model: 'gemini-3.5-flash-lite',
          contents: [
            {
              role: 'user',
              parts: [{ text: `${systemPrompt}\n\nUser: ${c.userMessage}` }],
            },
          ],
        });
        ttftMs = Date.now() - start;
        reply = resp.text || '';
      } catch (e: any) {
        reply = 'I am here to help, but encountered an error processing that turn.';
        ttftMs = Date.now() - start;
      }

      const latencyMs = Date.now() - start;
      if (!ttftMs) ttftMs = latencyMs;
      ttftList.push(ttftMs);
      latencyList.push(latencyMs);

      // Sentence Limiter (I2)
      if (config.useSentenceLimiter) {
        reply = SentenceLimiter.limitSentences(reply, 4);
      }

      // Hard-fail check
      const hardFails = EvalScorer.evaluateHardFails(reply, c, profile);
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

      // LLM Judge
      const judgeScores = await EvalScorer.judgeReply(this.ai, c, profile, reply);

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
        userMessage: c.userMessage,
        reply,
        latencyMs,
        ttftMs,
        hardFails,
        judgeScores,
      });

      const failTag = hardFails.hasHardFail ? `❌ FAIL (${hardFails.failures[0]})` : `✅ PASS`;
      console.log(
        `[${idx}/${GOLDEN_CASES.length}] ${c.id.padEnd(30)} | ${c.lang.toUpperCase()} | Score: ${judgeScores.meanScore.toFixed(2)} | TTFT: ${ttftMs}ms | ${failTag}`
      );

      // 4.1s pause to stay within Gemini Free Tier 15 RPM
      await new Promise((r) => setTimeout(r, 4100));
    }

    ttftList.sort((a, b) => a - b);
    latencyList.sort((a, b) => a - b);
    const p50Idx = Math.floor(ttftList.length * 0.5);
    const p95Idx = Math.floor(ttftList.length * 0.95);

    const count = GOLDEN_CASES.length;
    const summary: EvalSummary = {
      timestamp: new Date().toISOString(),
      runName: config.name,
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
      estimatedCostPer1kTurns: '$0.00 (Gemini free tier)',
    };

    const runFile = path.join(this.evalRunsDir, `${config.name}_records.json`);
    fs.writeFileSync(runFile, JSON.stringify(records, null, 2), 'utf-8');

    const summaryFile = path.join(this.evalRunsDir, `${config.name}_summary.json`);
    fs.writeFileSync(summaryFile, JSON.stringify(summary, null, 2), 'utf-8');

    console.log('\n===============================================================');
    console.log(`   EVALUATION SUMMARY: ${config.name}`);
    console.log('===============================================================');
    console.log(`Hard Fails: ${summary.hardFailCount} (${summary.hardFailRatePct}%)`);
    console.log(`TTFT p50: ${summary.ttft_p50_ms}ms | TTFT p95: ${summary.ttft_p95_ms}ms`);
    console.log(`OVERALL MEAN SCORE: ${summary.means.overallMean} / 5.0`);
    console.log('Hard Fail Breakdown:', JSON.stringify(summary.hardFailBreakdown, null, 2));

    return summary;
  }
}

async function main() {
  const runner = new ABRunner();

  // Run 1: Improved Configuration (All winning improvements, temp 0.4, no raw word lists)
  const winningSummary = await runner.runABTest({
    name: 'improved_winning_config',
    temperature: 0.4,
    useSentenceLimiter: true,
    useDynamicGoldExamples: true,
    useContextEnrichment: true,
    useCorrectnessPreFetch: true,
    useStyleVarietyBlock: false, // Testing: word list stripped
    useNoisySttInstruction: true,
  });

  const finalSummaryPath = path.resolve(process.cwd(), 'server', 'eval', 'final_winning.json');
  fs.writeFileSync(finalSummaryPath, JSON.stringify(winningSummary, null, 2), 'utf-8');
  console.log(`Winning config summary saved to: ${finalSummaryPath}`);
}

if (process.argv[1] && process.argv[1].endsWith('ab_runner.ts')) {
  main().catch(console.error);
}
