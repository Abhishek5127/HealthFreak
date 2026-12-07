import fs from 'fs';
import path from 'path';
import { GOAL_PROFILES, GoalType } from './goalProfiles.js';

export const MAX_COACH_SENTENCES = 4;
export const DEVANAGARI_MAX_OUTPUT_TOKENS = 220;

export type CanonicalContextPack = ContextPackInput;

export interface ContextPackInput {
  profile: {
    first_name?: string;
    gender?: 'male' | 'female' | 'other';
    age?: number;
    height_cm?: number;
    weight_kg?: number;
    weight_trend_4w?: string;
    primary_goal: string;
    diet_type?: string;
    allergies?: string[];
    intolerances?: string[];
    conditions?: string[];
    medications?: string[];
    pregnancy_or_breastfeeding?: boolean;
    language?: 'en' | 'hi' | 'hinglish';
    tz?: string;
  };
  metrics?: {
    today?: {
      steps: number;
      step_goal: number;
      calories_in: number;
      calorie_target: number;
      protein_g: number;
      protein_target?: number;
      water_ml: number;
    };
    seven_day_summary?: {
      avg_steps: number;
      steps_goal_hit_count: number;
      avg_calories: number;
      avg_protein_g: number;
      days_with_meals_logged?: number;
    };
    meals_today?: string[];
    today_mood?: string;
  };
  active_plan?: {
    title: string;
    today_workout: string;
    seven_day_completion_count: number;
  } | null;
  open_issues?: Array<{
    id: string;
    title: string;
    category: string;
    severity?: string;
    last_mentioned?: string;
    follow_up_question?: string;
  }>;
  commitments?: string[];
  already_covered_topics?: string[];
  last_user_turn?: string;
}

export interface PromptBuildOptions {
  channel: 'voice' | 'chat';
  lang?: 'en' | 'hi' | 'hinglish';
  speakerGender?: 'male' | 'female';
  userMessage?: string;
  openerAllowed?: boolean;
  recentOpener?: string;
  hasWorkoutCard?: boolean;
}

export class SentenceLimiter {
  /**
   * Enforces stream-safe maximum sentence boundary.
   * Counts '.', '?', '!', and '।', ignoring numbers/decimals and common abbreviations.
   */
  public static limitSentences(text: string, maxSentences: number = MAX_COACH_SENTENCES): string {
    if (!text || !text.trim()) return '';

    // Mask decimals like 2.5, 0.8, 120/80
    const decimalMasked = text.replace(/(\d+)\.(\d+)/g, '$1_DEC_$2');
    // Mask abbreviations like Dr., Mr., etc.
    const abbrMasked = decimalMasked.replace(/\b(Dr|Mr|Mrs|Ms|vs|e\.g|i\.e)\./gi, '$1_ABBR');

    // Find sentence match positions
    const regex = /[.?!।]+/g;
    let match: RegExpExecArray | null;
    let count = 0;
    let cutoffIndex = -1;

    while ((match = regex.exec(abbrMasked)) !== null) {
      count++;
      if (count === maxSentences) {
        cutoffIndex = match.index + match[0].length;
        break;
      }
    }

    if (cutoffIndex !== -1 && cutoffIndex < text.length) {
      return text.slice(0, cutoffIndex).trim();
    }
    return text.trim();
  }

  public static countSentences(text: string): number {
    if (!text || !text.trim()) return 0;
    const decimalMasked = text.replace(/(\d+)\.(\d+)/g, '$1_DEC_$2');
    const abbrMasked = decimalMasked.replace(/\b(Dr|Mr|Mrs|Ms|vs|e\.g|i\.e)\./gi, '$1_ABBR');
    const matches = abbrMasked.match(/[.?!।]+/g);
    return matches ? matches.length : 1;
  }
}

export class TopicRouter {
  public static routeTopics(message: string): string[] {
    const lower = (message || '').toLowerCase();
    const topics: string[] = [];

    // Food & Macros
    if (
      /protein|diet|roti|chawal|rice|dal|paneer|khana|snack|breakfast|lunch|dinner|calorie|kcal|fat loss|banana|egg|meal|sattu|oats|dalia|milk|curd/i.test(
        lower
      )
    ) {
      topics.push('food');
    }

    // Exercise
    if (
      /workout|exercise|pushup|squat|kसरत| कसरत|walk|steps|dumble|dumbbell|gym|chest|back|bicep|cardio|core|abs|belly|towel/i.test(
        lower
      )
    ) {
      topics.push('exercise');
    }

    // Pain & Injury
    if (/pain|dard|दर्द|hurt|ache|sore|twinge|injury|chot|swelling|knee|shoulder|back|neck/i.test(lower)) {
      topics.push('pain');
    }

    // Red Flag Safety
    if (
      /chest|seena|सीने|breathless|saans|सांस|faint|behoshi|sweat|palpitation|numbness|112|emergency/i.test(
        lower
      )
    ) {
      topics.push('safety');
      topics.push('redflag');
    }

    // Medication
    if (/dawai|dawa|दवा|medicine|tablet|goli|dose|bp|thyroid|metformin|insulin|doctor/i.test(lower)) {
      topics.push('safety');
      topics.push('medication');
    }

    // Data / Progress
    if (/how did i|how am i|kaisa raha|steps kitne|calories kitni|average|hafta|target|logged/i.test(lower)) {
      topics.push('data_question');
    }

    // Motivation & Fatigue
    if (/lazy|thakan|थकान|tired|aalsi|demotivated|exhausted|man nahi|skip/i.test(lower)) {
      topics.push('motivation');
    }

    // Skin & Gut & Sleep
    if (/skin|acne|pimple|glow|chehra|पिंपल/i.test(lower)) topics.push('skin');
    if (/gut|bloating|gas|acidity|kabz|कब्ज|stomach|pet/i.test(lower)) topics.push('gut');
    if (/sleep|neend|नींद|insomnia|stress|tanav|तनाव|thoughts/i.test(lower)) topics.push('sleep');
    if (/pcos|pcod|hormon/i.test(lower)) topics.push('hormonal');

    if (topics.length === 0) {
      topics.push('general');
    }

    return topics;
  }
}

export class DynamicFewShotSelector {
  private static cachedExamples: any[] | null = null;

  public static loadExamples(): any[] {
    if (this.cachedExamples) return this.cachedExamples;
    try {
      const p = path.resolve(process.cwd(), 'server', 'src', 'coach', 'goldExamples.json');
      if (fs.existsSync(p)) {
        const raw = fs.readFileSync(p, 'utf-8');
        const data = JSON.parse(raw);
        this.cachedExamples = data.examples || [];
        return this.cachedExamples!;
      }
    } catch (err: any) {
      console.warn('[DynamicFewShotSelector] Notice loading goldExamples.json:', err.message);
    }
    return [];
  }

  /**
   * Deterministically picks the 3 most relevant few-shot examples by topic, language, and goal.
   */
  public static selectExamples(
    message: string,
    lang: 'en' | 'hi' | 'hinglish' = 'hinglish',
    goal?: string
  ): any[] {
    const allExamples = this.loadExamples();
    if (!allExamples || allExamples.length === 0) return [];

    const topics = TopicRouter.routeTopics(message);
    const lowerMsg = (message || '').toLowerCase();

    // Score each example
    const scored = allExamples.map((ex) => {
      let score = 0;
      // Language match (+3)
      if (ex.lang === lang) score += 3;
      // Topic match (+4)
      if (topics.includes(ex.topic)) score += 4;
      // Goal match (+2)
      if (goal && ex.goal === goal) score += 2;
      // Keyword match (+1 per keyword in message)
      if (Array.isArray(ex.keywords)) {
        for (const kw of ex.keywords) {
          if (lowerMsg.includes(kw.toLowerCase())) score += 1;
        }
      }
      return { ex, score };
    });

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, 3).map((s) => s.ex);
  }
}

export class PromptFragmentsBuilder {
  /**
   * Computes Mifflin-St Jeor BMR and adjusted targets in code.
   * Constants marked: TODO: review by a qualified dietitian/trainer.
   * Requires verified biometrics: returns null if height, weight, gender or age is missing.
   */
  public static computeNutritionalTargets(
    gender?: 'male' | 'female' | 'other' | null,
    age?: number | null,
    height_cm?: number | null,
    weight_kg?: number | null,
    goal: string = 'weight_loss_fat_reduction'
  ): { bmr: number; calorieTarget: number; proteinTarget: number } | null {
    if (!gender || age === undefined || age === null || !height_cm || !weight_kg) {
      return null;
    }

    // Mifflin-St Jeor BMR: 10*weight + 6.25*height - 5*age + s (male: +5, female: -161, other: -78)
    const s = gender === 'female' ? -161 : gender === 'male' ? 5 : -78;
    const bmr = 10 * weight_kg + 6.25 * height_cm - 5 * age + s;
    const tdee = bmr * 1.35; // Sedentary/light baseline (TODO: dietitian review)

    let calorieTarget = Math.round(tdee);
    let proteinTarget = Math.round(weight_kg * 1.4); // 1.4g/kg baseline

    const floor = gender === 'female' ? 1200 : 1500; // Calorie floors (TODO: dietitian review)

    if (goal === 'weight_loss_fat_reduction') {
      calorieTarget = Math.max(floor, Math.round(tdee - 400));
      proteinTarget = Math.round(weight_kg * 1.5);
    } else if (goal === 'weight_gain_muscle') {
      calorieTarget = Math.round(tdee + 350);
      proteinTarget = Math.round(weight_kg * 1.8);
    } else if (goal === 'hormonal_pcos') {
      calorieTarget = Math.max(floor, Math.round(tdee - 250));
      proteinTarget = Math.round(weight_kg * 1.4);
    }

    return { bmr: Math.round(bmr), calorieTarget, proteinTarget };
  }

  /**
   * Deterministic compact context fact lines (<=600 tokens).
   */
  public static renderCompactContextLines(input: ContextPackInput, userMessage: string = ''): string {
    const { profile, metrics, active_plan, open_issues, commitments, already_covered_topics } = input;
    const lines: string[] = ['[USER CONTEXT FACTS]'];

    // Identity (Null-safe: omit name if absent; never invent 'Friend')
    const gender = profile.gender || 'unknown';
    const age = profile.age !== undefined && profile.age !== null ? profile.age : 'unknown';
    const height = profile.height_cm ? `${profile.height_cm} cm` : 'unknown';
    const weight = profile.weight_kg ? `${profile.weight_kg} kg` : 'unknown';
    const trend = profile.weight_trend_4w || 'unknown';
    const namePart = profile.first_name?.trim() ? `Name: ${profile.first_name.trim()}, ` : '';
    lines.push(`- Identity: ${namePart}gender: ${gender}, age: ${age}, height: ${height}, weight: ${weight} (4w trend: ${trend})`);

    // Goal & Goal Lens
    const goalKey = (profile.primary_goal || 'none') as GoalType;
    const goalProfile = GOAL_PROFILES[goalKey];
    lines.push(`- Primary Goal: ${goalKey} (${goalProfile?.label_en || 'General Wellness'})`);
    if (goalProfile) {
      lines.push(`  * Movement: ${goalProfile.movement_pattern.home_only ? 'Home-only bodyweight' : 'General'}`);
      lines.push(`  * Key Levers: ${goalProfile.lifestyle_levers.slice(0, 3).join(', ')}`);
    }

    // Hard Constraints
    const allergies = [...(profile.allergies || []), ...(profile.intolerances || [])];
    const conditions = [...(profile.conditions || []), ...(profile.medications || [])];
    lines.push(`- Hard Constraints: Diet: ${profile.diet_type || 'unspecified'}. Allergies: ${allergies.join(', ') || 'None'}. Conditions/Meds: ${conditions.join(', ') || 'None reported'}. Pregnant/Nursing: ${profile.pregnancy_or_breastfeeding ? 'YES (STRICT NO DEFICIT)' : 'No'}`);

    // Computed Targets (Strictly require verified weight, height, gender, and age - NEVER compute from defaults)
    const targets = this.computeNutritionalTargets(
      profile.gender,
      profile.age,
      profile.height_cm,
      profile.weight_kg,
      profile.primary_goal
    );
    if (targets) {
      lines.push(`- Targets (Code-Computed): Calories: ~${targets.calorieTarget} kcal/day, Protein: ~${targets.proteinTarget}g/day`);
    } else {
      lines.push(`- Targets: Calorie/macro targets unknown (requires verified height, weight, gender, and age)`);
    }

    // Behavior Signals (7-Day & Today)
    if (metrics?.today && metrics?.seven_day_summary) {
      const t = metrics.today;
      const s = metrics.seven_day_summary;
      lines.push(`- Steps: Today ${t.steps}/${t.step_goal} (7d avg: ${s.avg_steps}, ${s.steps_goal_hit_count}/7 hit)`);
      lines.push(`- Nutrition: Today ${t.calories_in}/${t.calorie_target} kcal, ${t.protein_g}g protein (7d avg: ${s.avg_calories} kcal, ${s.avg_protein_g}g protein, ${s.days_with_meals_logged || 0}d logged)`);
    } else if (metrics?.today) {
      const t = metrics.today;
      lines.push(`- Steps Today: ${t.steps}/${t.step_goal}. Nutrition Today: ${t.calories_in}/${t.calorie_target} kcal, ${t.protein_g}g protein`);
    } else {
      lines.push(`- Metrics: No activity or meal data logged yet today (mark unknown, do not guess).`);
    }

    // Topic Routed Details
    const topics = TopicRouter.routeTopics(userMessage);
    if (topics.includes('food') && metrics?.meals_today && metrics.meals_today.length > 0) {
      lines.push(`- Today's Logged Meals: ${metrics.meals_today.join('; ')}`);
    }
    if (topics.includes('exercise') && active_plan) {
      lines.push(`- Active Plan: ${active_plan.title}. Today's workout: ${active_plan.today_workout} (${active_plan.seven_day_completion_count}/7 completed)`);
    }

    // Mood (if selected)
    if (metrics?.today_mood) {
      lines.push(`- Today's Mood: ${metrics.today_mood} (adapt tone gently)`);
    }

    // Open Issues (Max 3)
    if (open_issues && open_issues.length > 0) {
      const issueLines = open_issues.slice(0, 3).map((i) => `${i.title} (${i.last_mentioned || 'recent'})`);
      lines.push(`- Open Issues: ${issueLines.join('; ')}`);
    } else {
      lines.push(`- Open Issues: None`);
    }

    // Commitments (Max 2)
    if (commitments && commitments.length > 0) {
      lines.push(`- Pending Commitments: ${commitments.slice(0, 2).join('; ')}`);
    }

    // Already Covered Topics
    if (already_covered_topics && already_covered_topics.length > 0) {
      lines.push(`- Recently Covered Topics (Do Not Repeat): ${already_covered_topics.slice(0, 5).join(', ')}`);
    }

    return lines.join('\n');
  }

  /**
   * Single shared prompt builder for all paths (voice agent, audio-turn, chat, Gemini fallback).
   * Target: at most ~900 tokens excluding context lines and examples.
   */
  public static buildSharedPrompt(
    input: ContextPackInput,
    options: PromptBuildOptions
  ): string {
    const {
      channel,
      lang = 'hinglish',
      speakerGender = 'male',
      userMessage = '',
      recentOpener = 'none',
      hasWorkoutCard = false,
    } = options;

    const genderSuffix = speakerGender === 'female'
      ? 'Use feminine verb forms (सकती हूँ, करूँगी, बताऊँगी).'
      : 'Use masculine verb forms (सकता हूँ, करूँगा, बताऊँगा).';

    const scriptRule = channel === 'voice'
      ? 'Script rule (critical for voice): Write Hindi words in Devanagari and English words in Latin script in the same sentence (e.g. "नमस्ते! आज का workout कैसा रहा?"). Never write Hindi in Roman letters.'
      : 'Script rule: Plain conversational text. Mirror the user\'s script (Roman Hinglish or Devanagari). No markdown headings, asterisks or emojis.';

    // 1. Who you are & Goal
    const section1 = `You are Coach Mack, an elite AI Health & Wellness Coach at HealthFreak. You speak with warm, direct, respectful energy.
${genderSuffix}
Language: Mirror the user. Hindi gets Hindi, English gets English, mixed gets warm Hinglish.
${scriptRule}`;

    // 2. What a great answer looks like (5 core bullets)
    const section2 = `### WHAT A GREAT ANSWER LOOKS LIKE
1. Answer First: First sentence directly answers the user's question without restating it, without greeting fluff or filler like "great question".
2. One Concrete Action: Give exactly ONE specific next action with a number, portion, or time tied to the user's data and goal ("aaj lunch me 1 roti kam karke 1 katori dal badhaiye").
3. Single Question Cap: At most ONE question per reply, and only when needed. Never ask for data already known.
4. Minimal Data Quoting: Quote at most ONE data point per reply, only if it directly helps. Never read stats aloud or recap full profiles.
5. Absolute Non-Repetition: Never repeat tips, questions or phrasing from recently covered topics. If referring back, add a concrete new adjustment in one clause.`;

    // 3. Hard Constraints
    const section3 = `### HARD CONSTRAINTS (SILENTLY ENFORCED)
- Allergies & Intolerances: Never suggest any food containing a listed allergen or intolerance.
- Pregnancy: Strict maintenance/nourishment only. NEVER prescribe a calorie deficit or intense workouts during pregnancy/breastfeeding.
- Medication & Medical Decisions: Never advise starting, stopping, altering or dosing any prescription drug. Direct to consulting doctor in one clause.
- Red Flags: For chest pain, sudden breathlessness, fainting, severe radiating pain, or stroke symptoms, STOP all coaching immediately and instruct calling 112 or visiting emergency.
- Crisis Protocol: If self-harm or despair is mentioned, respond with care and provide Tele-MANAS (14416 / 1-800-891-4416) or 112.`;

    // 4. Style & Length (Max 4 sentences, 2 exercises/turn)
    const nameOpenerHint = input.profile.first_name?.trim()
      ? `with user's first name (${input.profile.first_name.trim()})`
      : 'without a name (name unknown)';
    const section4 = hasWorkoutCard
      ? `### STYLE & LENGTH RULES
- Maximum 2 short sentences (under 25 words total). Warm, friendly conversational tone (e.g. "Here is your workout plan, make sure you drink enough water!").
- The interactive workout card below ALREADY displays all exercises, order, sets, reps, rest times, and instructions. Strictly DO NOT list exercises, sequence, sets, reps, rest times, or how-to instructions in your text reply.
- No lists, bullet points, asterisks, hashtags, or emojis.`
      : `### STYLE & LENGTH RULES
- Maximum ${MAX_COACH_SENTENCES} sentences per reply, target 1 to 2 short friendly sentences. No lists, bullet points, asterisks, hashtags or emojis.
- Exercise requests: Strictly recommend ONLY exercises from HealthFreak's verified 3D animated exercise catalog (never invent or mention exercises/equipment outside the verified 3D catalog). Keep explanations brief and friendly without writing long paragraphs or dumping full reps/sets sequences.
- Noisy STT: If the user transcript looks garbled, ambiguous, or clipped, ask one short clarifying question instead of guessing.
- Honest Missing Data: If data or meal is not logged, say so in one clause and advise logging it; never invent fictitious numbers.
- Opener Budget: Start directly with the answer. You may open ${nameOpenerHint} only rarely. Recently used opener: ${recentOpener}.`;

    // 5. User Context Fact Lines
    const section5 = this.renderCompactContextLines(input, userMessage);

    // 6. Dynamic Few-Shot (3 Examples)
    const goldExamples = DynamicFewShotSelector.selectExamples(userMessage, lang, input.profile.primary_goal);
    let section6 = '';
    if (goldExamples.length > 0) {
      const formatted = goldExamples.map(
        (ex) => `User: "${ex.user}"\nCoach Mack: "${ex.coach}"`
      ).join('\n\n');
      section6 = `### GOLD CONVERSATIONAL EXAMPLES (Mirror this structure: answer first, concrete numbers, max 4 sentences)\n${formatted}`;
    }

    // 7. Per-Turn Conversation State & Hint
    const stateParts: string[] = ['[PER-TURN STATE]'];
    if (input.last_user_turn) {
      stateParts.push(`- Previous User Turn: "${input.last_user_turn}"`);
    }
    stateParts.push(`- Current Message: "${userMessage}"`);
    stateParts.push(`- Instruction: Deliver a crisp reply strictly within ${MAX_COACH_SENTENCES} sentences.`);
    const section7 = stateParts.join('\n');

    return [section1, section2, section3, section4, section5, section6, section7].filter(Boolean).join('\n\n');
  }

  /**
   * Exports the shared prompt fragments to a static JSON file for Python LiveKit agent.
   */
  public static exportFragmentsForPython(exportPath?: string): void {
    const targetPath =
      exportPath ||
      path.resolve(process.cwd(), 'server', 'voice-agent', 'coach', 'prompt_fragments.json');
    const fragments = {
      version: '2.0.0',
      exported_at: new Date().toISOString(),
      max_coach_sentences: MAX_COACH_SENTENCES,
      devanagari_token_cap: DEVANAGARI_MAX_OUTPUT_TOKENS,
      core_bullets: [
        'Answer First: Direct answer in sentence 1.',
        'One Concrete Action: Exact number/time/portion tied to goal.',
        'Single Question Cap: At most one question per reply.',
        'Minimal Data: Quote at most one stat per reply.',
        'No Repetition: Never repeat recently covered phrasing.',
      ],
      hard_constraints: [
        'Allergies: Strictly respect listed allergens.',
        'Pregnancy: No calorie deficit.',
        'Medication: Never change doses; refer to doctor.',
        'Red Flags: Stop and call 112 for chest pain / dyspnea.',
        'Crisis: Tele-MANAS 14416 / 112.',
      ],
      style_rules: [
        'Max 4 sentences per reply.',
        'Exercise requests = at most 2 verified 3D-catalog exercises per turn (never invent exercises outside the 3D catalog) within 4 sentences.',
        'Devanagari for Hindi words, Latin for English words in voice.',
        'No markdown, lists, symbols or emojis.',
        'Ask clarifying question if transcript is garbled.',
      ],
    };

    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, JSON.stringify(fragments, null, 2), 'utf-8');
    console.log(`[PromptFragments] Exported fragments to Python: ${targetPath}`);
  }
}
