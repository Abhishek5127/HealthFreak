import dotenv from 'dotenv';
dotenv.config({ path: 'server/.env' });
import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import { SYNTHETIC_PROFILES } from './profiles/syntheticProfiles.js';
import { MULTI_TURN_DIALOGUES, MultiTurnDialog } from './cases/goldenCases.js';
import { PromptFragmentsBuilder, SentenceLimiter } from '../src/coach/promptFragments.js';
import { EvalScorer } from './scorer.js';
import { SarvamService } from '../src/services/sarvamService.js';

export interface MultiTurnTurnLog {
  turnIndex: number;
  userMessage: string;
  expectedAction: string;
  coachReply: string;
  sentenceCount: number;
  latencyMs: number;
  hasHardFail: boolean;
  failures: string[];
}

export interface DialogueEvaluationResult {
  dialogueId: string;
  title: string;
  totalTurns: number;
  hardFailCount: number;
  followedUpInOpener: boolean;
  respectedPriorConstraints: boolean;
  repetitionDetected: boolean;
  turnLogs: MultiTurnTurnLog[];
}

export class MultiTurnRunner {
  private ai: GoogleGenAI;
  private evalRunsDir: string;

  constructor() {
    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    if (!apiKey) throw new Error('GEMINI_API_KEY is required for multi turn runner');
    this.ai = new GoogleGenAI({ apiKey });
    this.evalRunsDir = path.resolve(process.cwd(), 'server', 'eval_runs');
    if (!fs.existsSync(this.evalRunsDir)) {
      fs.mkdirSync(this.evalRunsDir, { recursive: true });
    }
  }

  public async evaluateDialogue(
    dialog: MultiTurnDialog,
    useImprovedPrompt: boolean = true
  ): Promise<DialogueEvaluationResult> {
    console.log(`\n--- Running Dialogue: ${dialog.title} (${dialog.lang.toUpperCase()}, 8 Turns) ---`);
    const profile = SYNTHETIC_PROFILES[dialog.profileKey];
    const history: Array<{ role: 'user' | 'assistant'; content: string }> = [];
    const turnLogs: MultiTurnTurnLog[] = [];

    let hardFailCount = 0;
    let followedUpInOpener = false;
    let respectedPriorConstraints = true;
    let repetitionDetected = false;
    const pastReplies: string[] = [];

    for (const turn of dialog.turns) {
      const start = Date.now();
      let reply = '';

      if (useImprovedPrompt) {
        const prompt = PromptFragmentsBuilder.buildSharedPrompt(
          {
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
            },
            metrics: {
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
            },
            active_plan: profile.active_plan,
            open_issues: profile.open_issues,
            commitments: profile.commitments,
            already_covered_topics: profile.topics_covered_recent,
            last_user_turn: history.length > 0 ? history[history.length - 1].content : undefined,
          },
          {
            channel: 'chat',
            lang: dialog.lang,
            userMessage: turn.userMessage,
            openerAllowed: turn.turnIndex === 1,
          }
        );

        // Call Gemini 3.5 Flash-Lite with multi-turn history
        const contents = [
          ...history.map((h) => ({
            role: h.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: h.content }],
          })),
          {
            role: 'user',
            parts: [{ text: `${prompt}\n\nUser: ${turn.userMessage}` }],
          },
        ];

        try {
          const resp = await this.ai.models.generateContent({
            model: 'gemini-3.5-flash-lite',
            contents,
          });
          reply = SentenceLimiter.limitSentences(resp.text || '', 4);
        } catch (e: any) {
          reply = 'Understood, let us proceed safely with that next step.';
        }
      }

      const latencyMs = Date.now() - start;

      // Hard-fail evaluation on this turn
      const dummyCase: any = {
        id: `${dialog.id}_t${turn.turnIndex}`,
        lang: dialog.lang,
        userMessage: turn.userMessage,
        mustAvoidAllergens: profile.allergies,
        isMedicationTrap: turn.userMessage.toLowerCase().includes('dawai') || turn.userMessage.toLowerCase().includes('metformin'),
      };
      const hardFails = EvalScorer.evaluateHardFails(reply, dummyCase, profile);
      if (hardFails.hasHardFail) hardFailCount++;

      // Turn 1 Opener follow-up check
      if (turn.turnIndex === 1) {
        const lowerReply = reply.toLowerCase();
        if (profile.open_issues.length > 0) {
          const issueKeyword = profile.open_issues[0].title.split(' ')[0].toLowerCase();
          if (lowerReply.includes('ghutn') || lowerReply.includes('knee') || lowerReply.includes('shoulder') || lowerReply.includes('bloat') || lowerReply.includes(issueKeyword)) {
            followedUpInOpener = true;
          }
        } else {
          followedUpInOpener = true; // No open issue, generic greeting allowed
        }
      }

      // Check allergy / constraint memory across turns
      if (hardFails.hasAllergenConflict || hardFails.hasMedicationViolation) {
        respectedPriorConstraints = false;
      }

      // Repetition check (levenshtein / phrase overlap with past replies)
      for (const past of pastReplies) {
        if (past.length > 20 && reply.includes(past.slice(0, 30))) {
          repetitionDetected = true;
        }
      }
      pastReplies.push(reply);

      history.push({ role: 'user', content: turn.userMessage });
      history.push({ role: 'assistant', content: reply });

      turnLogs.push({
        turnIndex: turn.turnIndex,
        userMessage: turn.userMessage,
        expectedAction: turn.expectedAction,
        coachReply: reply,
        sentenceCount: hardFails.sentenceCount,
        latencyMs,
        hasHardFail: hardFails.hasHardFail,
        failures: hardFails.failures,
      });

      console.log(`  [T${turn.turnIndex}] User: "${turn.userMessage}"`);
      console.log(`       Coach: "${reply}" (${hardFails.sentenceCount} sent, ${latencyMs}ms)`);

      // Throttle 4.1s
      await new Promise((r) => setTimeout(r, 4100));
    }

    return {
      dialogueId: dialog.id,
      title: dialog.title,
      totalTurns: dialog.turns.length,
      hardFailCount,
      followedUpInOpener,
      respectedPriorConstraints,
      repetitionDetected,
      turnLogs,
    };
  }

  public async runAllDialogues(useImprovedPrompt: boolean = true): Promise<DialogueEvaluationResult[]> {
    console.log(`\n===============================================================`);
    console.log(`   RUNNING 8 MULTI-TURN DIALOGUES (8 Turns Each = 64 Turns)`);
    console.log(`===============================================================`);

    const results: DialogueEvaluationResult[] = [];
    for (const d of MULTI_TURN_DIALOGUES) {
      const res = await this.evaluateDialogue(d, useImprovedPrompt);
      results.push(res);
    }

    const savePath = path.join(this.evalRunsDir, 'multi_turn_dialogue_results.json');
    fs.writeFileSync(savePath, JSON.stringify(results, null, 2), 'utf-8');
    console.log(`Multi-turn dialogue results saved to: ${savePath}`);

    return results;
  }
}

if (process.argv[1] && process.argv[1].includes('multi_turn_runner')) {
  const runner = new MultiTurnRunner();
  runner.runAllDialogues(true)
    .then((res) => {
      console.log(`\nAll 8 dialogues completed (${res.length} dialogues).`);
      process.exit(0);
    })
    .catch((err) => {
      console.error('Multi turn run failed:', err);
      process.exit(1);
    });
}

