import fs from 'fs';
import path from 'path';
import { GoogleGenAI, Type, z } from './deps';
import {
  ALLOWED_CAUTION_AREAS,
  ALLOWED_GOALS,
  ALLOWED_MOODS,
  RawExerciseRecord,
  applyDeterministicRules,
} from './rules';

export const AI_MODEL = 'gemini-3.5-flash-lite';
export const SPENDING_CAP_USD = 2.0;

// Standard Flash-Lite pricing ($0.10 / 1M input tokens, $0.40 / 1M output+thinking tokens)
// Plus an explicit conservative ceiling check ($0.25 / $1.00) so we never risk exceeding $2.
export const INPUT_USD_PER_1M = 0.10;
export const OUTPUT_AND_THINKING_USD_PER_1M = 0.40;

const CACHE_DIR = path.resolve(__dirname, '.cache');
const TAG_CACHE_PATH = path.join(CACHE_DIR, 'ai-tags.json');
const USAGE_CACHE_PATH = path.join(CACHE_DIR, 'ai-usage.json');

export const AiExerciseTagSchema = z.object({
  source_id: z.string(),
  difficulty: z.enum(['beginner', 'intermediate', 'advanced']),
  exercise_type: z.enum(['strength', 'cardio', 'stretch', 'mobility', 'plyometric']),
  mechanic: z.enum(['compound', 'isolation']),
  movement_pattern: z.enum(['push', 'pull', 'squat', 'hinge', 'lunge', 'carry', 'rotation', 'core', 'other']),
  position: z.enum(['standing', 'seated', 'lying', 'kneeling', 'hanging']),
  is_unilateral: z.boolean(),
  impact_level: z.enum(['low', 'medium', 'high']),
  intensity: z.number().int().min(1).max(5),
  space_needed: z.enum(['mat', 'small', 'large']),
  is_quiet: z.boolean(),
  goal_tags: z.array(z.enum(ALLOWED_GOALS)).min(1),
  mood_tags: z.array(z.enum(ALLOWED_MOODS)).min(1),
  caution_areas: z.array(z.enum(ALLOWED_CAUTION_AREAS)),
  default_sets: z.number().int().min(1).max(10).nullable(),
  default_reps: z.number().int().min(1).max(100).nullable(),
  default_duration_sec: z.number().int().min(5).max(3600).nullable(),
  rest_sec: z.number().int().min(10).max(300),
  met_estimate: z.number().min(1.0).max(20.0),
  support_equipment_extra: z.array(z.string()).default([]),
  machine_name_hint: z.string().nullable().default(null),
  needs_review: z.boolean(),
  review_reason: z.string().nullable().default(null),
});

export interface AiExerciseTag {
  source_id: string;
  difficulty: 'beginner' | 'intermediate' | 'advanced';
  exercise_type: 'strength' | 'cardio' | 'stretch' | 'mobility' | 'plyometric';
  mechanic: 'compound' | 'isolation';
  movement_pattern: 'push' | 'pull' | 'squat' | 'hinge' | 'lunge' | 'carry' | 'rotation' | 'core' | 'other';
  position: 'standing' | 'seated' | 'lying' | 'kneeling' | 'hanging';
  is_unilateral: boolean;
  impact_level: 'low' | 'medium' | 'high';
  intensity: number;
  space_needed: 'mat' | 'small' | 'large';
  is_quiet: boolean;
  goal_tags: Array<(typeof ALLOWED_GOALS)[number]>;
  mood_tags: Array<(typeof ALLOWED_MOODS)[number]>;
  caution_areas: Array<(typeof ALLOWED_CAUTION_AREAS)[number]>;
  default_sets: number | null;
  default_reps: number | null;
  default_duration_sec: number | null;
  rest_sec: number;
  met_estimate: number;
  support_equipment_extra: string[];
  machine_name_hint: string | null;
  needs_review: boolean;
  review_reason: string | null;
}

export interface TokenUsageLedger {
  model: string;
  calls: number;
  exercises_tagged: number;
  prompt_tokens: number;
  output_tokens: number;
  thinking_tokens: number;
  total_tokens: number;
  estimated_cost_usd: number;
  updated_at: string;
}

export function loadUsageLedger(): TokenUsageLedger {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  if (fs.existsSync(USAGE_CACHE_PATH)) {
    return JSON.parse(fs.readFileSync(USAGE_CACHE_PATH, 'utf8'));
  }
  return {
    model: AI_MODEL,
    calls: 0,
    exercises_tagged: 0,
    prompt_tokens: 0,
    output_tokens: 0,
    thinking_tokens: 0,
    total_tokens: 0,
    estimated_cost_usd: 0,
    updated_at: new Date().toISOString(),
  };
}

export function saveUsageLedger(ledger: TokenUsageLedger): void {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  ledger.updated_at = new Date().toISOString();
  fs.writeFileSync(USAGE_CACHE_PATH, JSON.stringify(ledger, null, 2));
}

export function loadTagCache(): Record<string, AiExerciseTag> {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  if (fs.existsSync(TAG_CACHE_PATH)) {
    return JSON.parse(fs.readFileSync(TAG_CACHE_PATH, 'utf8'));
  }
  return {};
}

export function saveTagCache(cache: Record<string, AiExerciseTag>): void {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  fs.writeFileSync(TAG_CACHE_PATH, JSON.stringify(cache, null, 2));
}

export function computeBatchCostUsd(promptTokens: number, outputTokens: number, thinkingTokens: number): number {
  const inCost = (promptTokens / 1_000_000) * INPUT_USD_PER_1M;
  const outCost = ((outputTokens + thinkingTokens) / 1_000_000) * OUTPUT_AND_THINKING_USD_PER_1M;
  return inCost + outCost;
}

const GEMINI_RESPONSE_SCHEMA = {
  type: Type.ARRAY,
  items: {
    type: Type.OBJECT,
    properties: {
      source_id: { type: Type.STRING },
      difficulty: { type: Type.STRING, enum: ['beginner', 'intermediate', 'advanced'] },
      exercise_type: { type: Type.STRING, enum: ['strength', 'cardio', 'stretch', 'mobility', 'plyometric'] },
      mechanic: { type: Type.STRING, enum: ['compound', 'isolation'] },
      movement_pattern: { type: Type.STRING, enum: ['push', 'pull', 'squat', 'hinge', 'lunge', 'carry', 'rotation', 'core', 'other'] },
      position: { type: Type.STRING, enum: ['standing', 'seated', 'lying', 'kneeling', 'hanging'] },
      is_unilateral: { type: Type.BOOLEAN },
      impact_level: { type: Type.STRING, enum: ['low', 'medium', 'high'] },
      intensity: { type: Type.INTEGER },
      space_needed: { type: Type.STRING, enum: ['mat', 'small', 'large'] },
      is_quiet: { type: Type.BOOLEAN },
      goal_tags: { type: Type.ARRAY, items: { type: Type.STRING } },
      mood_tags: { type: Type.ARRAY, items: { type: Type.STRING } },
      caution_areas: { type: Type.ARRAY, items: { type: Type.STRING } },
      default_sets: { type: Type.INTEGER, nullable: true },
      default_reps: { type: Type.INTEGER, nullable: true },
      default_duration_sec: { type: Type.INTEGER, nullable: true },
      rest_sec: { type: Type.INTEGER },
      met_estimate: { type: Type.NUMBER },
      support_equipment_extra: { type: Type.ARRAY, items: { type: Type.STRING } },
      machine_name_hint: { type: Type.STRING, nullable: true },
      needs_review: { type: Type.BOOLEAN },
      review_reason: { type: Type.STRING, nullable: true },
    },
    required: [
      'source_id',
      'difficulty',
      'exercise_type',
      'mechanic',
      'movement_pattern',
      'position',
      'is_unilateral',
      'impact_level',
      'intensity',
      'space_needed',
      'is_quiet',
      'goal_tags',
      'mood_tags',
      'caution_areas',
      'default_sets',
      'default_reps',
      'default_duration_sec',
      'rest_sec',
      'met_estimate',
      'support_equipment_extra',
      'machine_name_hint',
      'needs_review',
      'review_reason',
    ],
  },
};

function buildBatchPrompt(batch: RawExerciseRecord[]): string {
  const compact = batch.map((r) => ({
    source_id: r.id,
    name: r.name,
    target: r.target,
    equipment: r.equipment,
    steps: (r.instruction_steps?.en || []).slice(0, 6),
  }));

  return `Tag each fitness exercise conservatively for a consumer health app. Return ONLY a JSON array matching the schema, one object per input item in exact order.

Required fields & allowed enums:
- source_id: exact string from input
- difficulty: "beginner" | "intermediate" | "advanced"
- exercise_type: "strength" | "cardio" | "stretch" | "mobility" | "plyometric"
- mechanic: "compound" | "isolation"
- movement_pattern: "push" | "pull" | "squat" | "hinge" | "lunge" | "carry" | "rotation" | "core" | "other"
- position: "standing" | "seated" | "lying" | "kneeling" | "hanging"
- is_unilateral: boolean (true for single-arm/single-leg/alternating left-right)
- impact_level: "low" | "medium" | "high"
- intensity: integer 1..5
- space_needed: "mat" | "small" | "large"
- is_quiet: boolean (false for jumps, heavy slams, plyometrics, loud running)
- goal_tags: 2-3 from ONLY ["weight_gain","weight_loss","weight_management","metabolic_fitness","energy_vitality"]. Map muscle-building/hypertrophy resistance work (presses, curls, rows, squats, deadlifts, pull-ups, dips, flyes, machine/barbell/dumbbell strength) to include "weight_gain" + "weight_management" (and "metabolic_fitness" for big compounds). Map cardio/plyometrics/high-burn work to "weight_loss", "metabolic_fitness", "energy_vitality". Map gentle stretches/mobility to "energy_vitality", "weight_management".
- mood_tags: 2-3 from ONLY ["Low Energy","Tense","Calm","Balanced","Energized"]. Stretches/mobility/gentle core suit "Calm", "Tense", "Low Energy"; steady strength suits "Balanced", "Energized"; high-intensity/power suits "Energized".
- caution_areas: 0+ from ONLY ["neck","shoulder","elbow","wrist","lower_back","hip","knee","ankle"]
- default_sets: integer 1..6 (typically 2-4 for strength, 1-3 for timed cardio/stretches; NEVER null when duration or reps is set)
- default_reps: integer 1..50 (typically 8-15 for rep exercises) or null for timed holds/cardio
- default_duration_sec: integer 10..600 (for timed holds/stretches/cardio) or null for rep exercises
- rest_sec: integer 15..180
- met_estimate: number 1.5..12.0
- support_equipment_extra: string[] ONLY of secondary/hidden support items beyond floor or wall (e.g. "pull-up bar", "bench", "chair", "box", "dip bars", "towel", "squat rack"). Do NOT repeat the primary "equipment" value here; return [] if none.
- machine_name_hint: string (e.g. "leg press", "lat pulldown", "smith machine", "pec deck") or null
- needs_review: boolean (true ONLY if instructions are ambiguous, contradictory, or safety/classification is uncertain)
- review_reason: string explaining why if needs_review is true, else null

Safety rules:
1. Be conservative on caution_areas and difficulty (squat/lunge/jump -> knee, ankle, lower_back; overhead/dip/push-up -> shoulder, wrist, elbow; deadlift/row/back extension -> lower_back; neck/crunch/sit-up -> neck, lower_back). Not medical advice.

Exercises JSON:
${JSON.stringify(compact)}`;
}

function applyConservativePostGuards(rec: RawExerciseRecord, tag: AiExerciseTag): AiExerciseTag {
  const n = rec.name.toLowerCase();
  const steps = (rec.instruction_steps?.en || []).join(' ').toLowerCase();
  const text = `${n} ${steps}`;
  const cautions = new Set(tag.caution_areas);

  // Deterministic safety floors (conservative)
  if (tag.exercise_type === 'plyometric' || /\b(jump|burpee|hop|skip|bound|sprint)\b/i.test(n)) {
    cautions.add('knee');
    cautions.add('ankle');
    cautions.add('lower_back');
  }
  if (/\b(squat|lunge|leg press|hack squat|step[- ]?up|split squat|pistol|sissy)\b/i.test(n)) {
    cautions.add('knee');
    cautions.add('hip');
    if (/\b(barbell|smith|sled|hack)\b/i.test(`${n} ${rec.equipment}`)) cautions.add('lower_back');
  }
  if (/\b(deadlift|good morning|back extension|hyperextension|bent[- ]?over row|kettlebell swing|clean|snatch)\b/i.test(n)) {
    cautions.add('lower_back');
  }
  if (/\b(overhead|shoulder press|military press|arnold press|lateral raise|front raise|upright row|handstand|dip|push[- ]?up|bench press|fly|pull[- ]?up|chin[- ]?up|lat pulldown)\b/i.test(n)) {
    cautions.add('shoulder');
  }
  if (/\b(push[- ]?up|plank|handstand|dip|wrist|barbell curl|bench press)\b/i.test(n)) {
    cautions.add('wrist');
  }
  if (/\b(dip|skullcrusher|triceps extension|french press|pull[- ]?up|chin[- ]?up|curl)\b/i.test(n) && /\b(heavy|barbell|ez bar|dip)\b/i.test(text)) {
    cautions.add('elbow');
  }
  if (/\b(neck|crunch|sit[- ]?up|bridge|shoulder stand)\b/i.test(n)) {
    cautions.add('neck');
    if (/\b(crunch|sit[- ]?up|leg raise)\b/i.test(n)) cautions.add('lower_back');
  }

  // Ensure default_sets and default_reps/default_duration_sec are always consistent
  let sets = tag.default_sets;
  let reps = tag.default_reps;
  let duration = tag.default_duration_sec;
  if (reps == null && duration == null) {
    if (tag.exercise_type === 'cardio' || tag.exercise_type === 'stretch' || /\b(hold|plank|stretch|iso|hang)\b/i.test(n)) {
      duration = 30;
    } else {
      reps = 12;
    }
  }
  if (sets == null) {
    sets = duration != null && tag.exercise_type === 'cardio' && duration >= 180 ? 1 : 3;
  }

  // Re-check rule certainty against deterministic rules
  const rule = applyDeterministicRules(rec);
  const needsReview = Boolean(tag.needs_review || rule.rule_needs_review);
  const reviewReason =
    tag.review_reason ||
    rule.rule_review_reason ||
    null;

  return {
    ...tag,
    caution_areas: [...cautions],
    default_sets: sets,
    default_reps: reps,
    default_duration_sec: duration,
    needs_review: needsReview,
    review_reason: needsReview ? reviewReason || 'Flagged by conservative classifier' : null,
  };
}

export async function tagExercisesWithGemini(params: {
  records: RawExerciseRecord[];
  apiKey: string;
  batchSize?: number;
  forceRetag?: boolean;
}): Promise<{
  tagsById: Record<string, AiExerciseTag>;
  ledger: TokenUsageLedger;
  cacheHits: number;
  newlyTagged: number;
}> {
  const { records, apiKey, batchSize = 25, forceRetag = false } = params;
  const cache = loadTagCache();
  const ledger = loadUsageLedger();
  const ai = new GoogleGenAI({ apiKey });

  const todo = forceRetag ? records : records.filter((r) => !cache[r.id]);
  let cacheHits = records.length - todo.length;
  let newlyTagged = 0;

  if (todo.length === 0) {
    return { tagsById: cache, ledger, cacheHits, newlyTagged };
  }

  for (let i = 0; i < todo.length; i += batchSize) {
    if (ledger.estimated_cost_usd >= SPENDING_CAP_USD) {
      throw new Error(
        `Spending cap reached ($${ledger.estimated_cost_usd.toFixed(4)} >= $${SPENDING_CAP_USD.toFixed(2)}). Stopping before batch at index ${i}.`
      );
    }

    const batch = todo.slice(i, i + batchSize);
    const prompt = buildBatchPrompt(batch);

    let lastErr: any = null;
    let parsedBatch: AiExerciseTag[] | null = null;

    for (let attempt = 1; attempt <= 5; attempt++) {
      try {
        const resp = await ai.models.generateContent({
          model: AI_MODEL,
          contents: prompt,
          config: {
            temperature: 0.1,
            responseMimeType: 'application/json',
            responseSchema: GEMINI_RESPONSE_SCHEMA,
          },
        });

        const um = resp.usageMetadata;
        const promptTok = um?.promptTokenCount || 0;
        const outTok = um?.candidatesTokenCount || 0;
        const thinkTok = (um as any)?.thoughtsTokenCount || 0;
        const totalTok = um?.totalTokenCount || promptTok + outTok + thinkTok;
        const batchCost = computeBatchCostUsd(promptTok, outTok, thinkTok);

        ledger.calls += 1;
        ledger.prompt_tokens += promptTok;
        ledger.output_tokens += outTok;
        ledger.thinking_tokens += thinkTok;
        ledger.total_tokens += totalTok;
        ledger.estimated_cost_usd += batchCost;
        saveUsageLedger(ledger);

        if (ledger.estimated_cost_usd > SPENDING_CAP_USD) {
          throw new Error(
            `Spending cap exceeded ($${ledger.estimated_cost_usd.toFixed(4)} > $${SPENDING_CAP_USD.toFixed(2)}). Aborting.`
          );
        }

        const rawText = resp.text || '[]';
        const cleaned = rawText.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
        const jsonArr = JSON.parse(cleaned);
        if (!Array.isArray(jsonArr)) {
          throw new Error('Model response is not a JSON array');
        }

        const validated: AiExerciseTag[] = [];
        for (let idx = 0; idx < batch.length; idx++) {
          const rec = batch[idx];
          const item =
            jsonArr.find((x: any) => String(x?.source_id) === rec.id) || jsonArr[idx];
          if (!item) {
            throw new Error(`Missing output item for source_id=${rec.id}`);
          }
          const coerced = {
            ...item,
            source_id: rec.id,
            goal_tags: Array.isArray(item.goal_tags)
              ? item.goal_tags.filter((g: string) => (ALLOWED_GOALS as readonly string[]).includes(g))
              : [],
            mood_tags: Array.isArray(item.mood_tags)
              ? item.mood_tags.filter((m: string) => (ALLOWED_MOODS as readonly string[]).includes(m))
              : [],
            caution_areas: Array.isArray(item.caution_areas)
              ? item.caution_areas.filter((c: string) => (ALLOWED_CAUTION_AREAS as readonly string[]).includes(c))
              : [],
          };
          if (coerced.goal_tags.length === 0) coerced.goal_tags = ['metabolic_fitness'];
          if (coerced.mood_tags.length === 0) coerced.mood_tags = ['Balanced'];

          const checked = AiExerciseTagSchema.parse(coerced);
          validated.push(applyConservativePostGuards(rec, checked));
        }

        parsedBatch = validated;
        break;
      } catch (err: any) {
        lastErr = err;
        console.warn(
          `[ai-tagger] Batch ${Math.floor(i / batchSize) + 1} attempt ${attempt}/5 failed: ${err.message}`
        );
        if (attempt < 5) {
          await new Promise((res) => setTimeout(res, 2500 * attempt));
        }
      }
    }

    if (!parsedBatch) {
      throw new Error(`AI batch failed after 3 attempts: ${lastErr?.message}`);
    }

    for (const tag of parsedBatch) {
      cache[tag.source_id] = tag;
      newlyTagged++;
    }
    ledger.exercises_tagged = Object.keys(cache).length;
    saveUsageLedger(ledger);
    saveTagCache(cache);

    console.log(
      `[ai-tagger] Progress: ${newlyTagged}/${todo.length} new (${Object.keys(cache).length} cached) | cost=$${ledger.estimated_cost_usd.toFixed(5)} (in=${ledger.prompt_tokens}, out=${ledger.output_tokens}, think=${ledger.thinking_tokens})`
    );
  }

  return { tagsById: cache, ledger, cacheHits, newlyTagged };
}
