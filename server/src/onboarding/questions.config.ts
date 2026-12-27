export const ONBOARDING_QUESTION_SET_VERSION = 2;

export const REALISM_CONFIG = {
  maxWeeklyLossKg: 1.0,
  maxWeeklyGainKg: 0.5,
  minHealthyAdultBmi: 18.5,
  maxAttemptsPerQuestionPerCall: 3,
} as const;

export type OnboardingQuestionId = 'q01' | 'q02' | 'q05' | 'q11';

export interface QuestionConfigEntry {
  id: OnboardingQuestionId | string;
  order: number;
  field: string;
  /** Target columns populated on health_profiles when committed */
  profileColumns: string[];
  intent: string;
  schema: Record<string, unknown>;
  validators: string[];
  /** 'always' = mandatory read-back confirm; 'conditional' = server triggers confirm when thresholds trip; 'never' */
  confirm: 'always' | 'conditional' | 'never';
  simplificationPrompts: [string, string, string];
  refusalExplanation: string;
}

export const ONBOARDING_QUESTIONS: QuestionConfigEntry[] = [
  {
    id: 'q01',
    order: 1,
    field: 'goal_detail',
    profileColumns: ['goal_detail'],
    intent: 'What exactly do you want to change about your signup goal? If primary goal is "None of the above", ask the health/fitness goal openly.',
    schema: { type: 'string', minLength: 3 },
    validators: ['nonEmptyHealthGoal', 'notUnrealistic', 'under18NoNumericWeightTarget'],
    confirm: 'never',
    simplificationPrompts: [
      'What specific change would you like to achieve around your main goal?',
      'In a few words, what would feel like real progress—more energy, fat loss, stamina, or building strength?',
      'Pick one simple focus for now: feeling fitter daily, better stamina, building strength, or healthier eating.',
    ],
    refusalExplanation: 'Knowing your specific focus helps me tailor safe meals and workouts instead of giving generic advice.',
  },
  {
    id: 'q02',
    order: 2,
    field: 'target_timeline',
    profileColumns: ['target_timeline'],
    intent: 'Any target or timeline/date in mind? Use signup target weight as context without asking for it again; "no target" is valid.',
    schema: {
      type: 'object',
      properties: {
        has_target: 'boolean',
        description: 'string',
        metric: 'string?',
        change_value: 'number?',
        duration_weeks: 'number?',
        target_weight_kg: 'number?',
      },
      required: ['has_target', 'description'],
    },
    validators: ['timelineRealismAndBmi', 'under18NoNumericWeightTarget'],
    confirm: 'never',
    simplificationPrompts: [
      'Do you have a particular timeline or date in mind for this goal, or no fixed deadline?',
      'Would you prefer a 2 to 3 month milestone, a 6-month pace, or no set deadline at all?',
      'Just say "3 months", "6 months", or "no target deadline" and we will pace it safely.',
    ],
    refusalExplanation: 'Knowing whether you have a deadline makes sure we do not set an unsafe or overly aggressive pace.',
  },
  {
    id: 'q05',
    order: 3,
    field: 'medical_conditions',
    profileColumns: ['medical_conditions'],
    intent: 'Any diagnosed medical conditions such as diabetes, BP, thyroid, PCOS, asthma, pregnancy, or others? Explicit "none" gives [].',
    schema: { type: 'array', items: 'string' },
    validators: ['explicitNoneOrStringArray'],
    confirm: 'never',
    simplificationPrompts: [
      'Do you have any ongoing medical conditions like diabetes, high BP, thyroid, PCOS, asthma, or anything else?',
      'Have you been diagnosed with sugar, blood pressure, thyroid, breathing issues, or none of these?',
      'Please say "none" if you do not have any diagnosed medical conditions, or name any condition you manage.',
    ],
    refusalExplanation: 'I ask about medical conditions so your meal and movement plan stays medically safe for you.',
  },
  {
    id: 'q11',
    order: 4,
    field: 'allergies_and_intolerances',
    profileColumns: ['allergies', 'intolerances'],
    intent: 'Do you have any food allergies or food intolerances (such as lactose intolerance)? Both must be known; lactose intolerance is an intolerance, not an allergy.',
    schema: {
      type: 'object',
      properties: {
        allergies: 'string[]',
        intolerances: 'string[]',
      },
      required: ['allergies', 'intolerances'],
    },
    validators: ['bothAllergiesAndIntolerancesKnown', 'lactoseIsIntolerance'],
    confirm: 'never',
    simplificationPrompts: [
      'Do you have any food allergies, or any food intolerances like milk/lactose or gluten?',
      'Does any food trigger an allergic reaction or stomach trouble like milk, nuts, eggs, wheat, or anything else?',
      'Please tell me both: any food allergies, and any foods your stomach does not tolerate—or say "none for both".',
    ],
    refusalExplanation: 'We must know both allergies and intolerances so your nutrition plan never includes trigger foods.',
  },
];

export const QUESTION_BY_ID: Record<string, QuestionConfigEntry> = Object.fromEntries(
  ONBOARDING_QUESTIONS.map((q) => [q.id, q])
);
