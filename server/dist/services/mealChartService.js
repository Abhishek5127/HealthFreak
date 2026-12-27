"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.MealChartService = void 0;
exports.isMealChartRequest = isMealChartRequest;
const index_js_1 = require("../config/index.js");
const DAY_LIST = [
    { day: 'Monday', shortDay: 'MON' },
    { day: 'Tuesday', shortDay: 'TUE' },
    { day: 'Wednesday', shortDay: 'WED' },
    { day: 'Thursday', shortDay: 'THU' },
    { day: 'Friday', shortDay: 'FRI' },
    { day: 'Saturday', shortDay: 'SAT' },
    { day: 'Sunday', shortDay: 'SUN' },
];
function isMealChartRequest(message, history) {
    const lower = message.toLowerCase();
    // Never hijack single-day routine edits/additions ("suggest me some fruits in my today's meal plan routine", "update it in routine")
    const explicitMultiDayChart = /\b(7\s*day|7-day|weekly\s+chart|meal\s+chart|diet\s+chart|full\s+week\s+meal|next\s*\d+\s*days|agle\s*\d+\s*din)\b/i.test(lower);
    const targetsSingleDayOrRoutine = /\b(today['’]?s?|tomorrow['’]?s?|tommorow['’]?s?|in\s+(?:my\s+)?(?:today['’]?s?\s+)?(?:meal\s+plan\s+)?routine|update\s+(?:it|this|that)\s+in\s+routine|breakfast|lunch|dinner|snack)\b/i.test(lower);
    if (targetsSingleDayOrRoutine && !explicitMultiDayChart) {
        return false;
    }
    // Direct meal/diet chart keywords
    const hasChartWord = /\b(chart|plan|schedule|routine|table|menu|7\s*day|7-day|weekly|week\s*ka|next\s*\d+\s*days|agle\s*\d+\s*din)\b/i.test(lower);
    const hasMealWord = /\b(meal|diet|food|khana|sabji|sabzi|skincare|skin\s*care|glow|weight|nutrition|breakfast|lunch|snacks?|dinner|eat|protein|veg|vegan)\b/i.test(lower);
    const isWorkout = /\b(workout|exercise|gym|pushup|squat|leg\s*day|chest|back|biceps|triceps|cardio|abs)\b/i.test(lower);
    if (isWorkout && !hasMealWord)
        return false;
    if (hasChartWord && hasMealWord)
        return true;
    // Follow-up like "I want chart", "chart banao", "chart do" when recent history discussed meals/skincare/diet
    if (hasChartWord && !isWorkout && Array.isArray(history) && history.length > 0) {
        const recentText = history.slice(-4).map((h) => h.content || '').join(' ').toLowerCase();
        if (/\b(meal|diet|food|khana|sabji|sabzi|skincare|skin|breakfast|lunch|dinner|protein|paneer|dal)\b/i.test(recentText)) {
            return true;
        }
    }
    return false;
}
class MealChartService {
    static async generateMealChart(params) {
        const { userMessage, conversationHistory = [], dietType = 'balanced', goal = 'overall wellness' } = params;
        const recentContext = conversationHistory
            .slice(-4)
            .map((h) => `${h.role}: ${h.content}`)
            .join('\n');
        const apiKey = index_js_1.config.gemini.apiKey || process.env.EXPO_PUBLIC_GEMINI_API_KEY || '';
        const model = index_js_1.config.gemini.model || 'gemini-2.0-flash';
        if (apiKey) {
            try {
                const prompt = `You are a clinical nutritionist for HealthFreak.
Generate a practical, realistic 7-day meal chart tailored to the user's request.
User request: "${userMessage}"
Recent conversation:
${recentContext || 'None'}
User diet preference: ${dietType} | Goal: ${goal}

Return ONLY valid JSON matching this exact structure (7 days, Monday to Sunday):
{
  "title": "Short descriptive chart title (e.g., 7-Day Skincare Meal Chart)",
  "subtitle": "7 days • Personalized Indian & balanced meals",
  "goalFocus": "2-3 word focus (e.g., Clear Skin Glow)",
  "days": [
    {
      "day": "Monday",
      "shortDay": "MON",
      "focusTag": "1-2 word highlight (e.g., Palak & Curd)",
      "breakfast": "Concise breakfast (under 55 chars)",
      "lunch": "Concise lunch (under 55 chars)",
      "snacks": "Concise evening snack (under 55 chars)",
      "dinner": "Concise dinner (under 55 chars)"
    }
  ]
}`;
                const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
                const res = await fetch(endpoint, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        contents: [{ parts: [{ text: prompt }] }],
                        generationConfig: {
                            temperature: 0.35,
                            responseMimeType: 'application/json',
                        },
                    }),
                });
                if (res.ok) {
                    const json = await res.json();
                    const raw = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
                    const cleaned = raw.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
                    const parsed = JSON.parse(cleaned);
                    if (Array.isArray(parsed?.days) && parsed.days.length >= 5) {
                        return {
                            id: `meal_chart_${Date.now()}`,
                            title: String(parsed.title || '7-Day Meal Chart'),
                            subtitle: String(parsed.subtitle || '7 days • Personalized'),
                            goalFocus: String(parsed.goalFocus || 'Balanced Nutrition'),
                            days: parsed.days.slice(0, 7).map((d, idx) => ({
                                day: String(d.day || DAY_LIST[idx]?.day || `Day ${idx + 1}`),
                                shortDay: String(d.shortDay || DAY_LIST[idx]?.shortDay || `D${idx + 1}`).toUpperCase().slice(0, 3),
                                focusTag: String(d.focusTag || 'Balanced'),
                                breakfast: String(d.breakfast || 'Curd bowl with seeds & fruit'),
                                lunch: String(d.lunch || 'Seasonal sabzi, dal & 2 rotis'),
                                snacks: String(d.snacks || 'Roasted makhana + green tea'),
                                dinner: String(d.dinner || 'Light soup, paneer/tofu & salad'),
                            })),
                        };
                    }
                }
            }
            catch (err) {
                console.warn('[MealChartService] Gemini chart generation fallback:', err?.message);
            }
        }
        // Deterministic clean fallback if Gemini is temporarily unavailable
        const fallbackSabzis = [
            { focus: 'Palak & Seeds', b: 'Dahi bowl + pumpkin & sunflower seeds', l: 'Palak paneer + 1 bowl dal + 2 rotis', s: 'Roasted makhana + green tea', d: 'Moong dal khichdi + cucumber salad' },
            { focus: 'Broccoli & Oats', b: 'Oats + chia seeds + berries', l: 'Broccoli stir-fry + rajma + brown rice', s: 'Handful of walnuts + apple slices', d: 'Clear veg soup + grilled paneer' },
            { focus: 'Lauki & Hydration', b: 'Poha with peanuts + green tea', l: 'Lauki chana dal + 2 multigrain rotis', s: 'Coconut water + soaked almonds', d: 'Vegetable dalia + curd' },
            { focus: 'Torai & Protein', b: 'Besan chilla + mint chutney', l: 'Torai sabzi + yellow dal + 2 rotis', s: 'Sprouts chaat with lemon', d: 'Tofu/paneer salad + warm soup' },
            { focus: 'Bhindi & Fiber', b: 'Curd + soaked almonds + papaya', l: 'Bhindi sabzi + masoor dal + 2 rotis', s: 'Roasted chana + herbal tea', d: 'Light quinoa/rice + mixed veg' },
            { focus: 'Shimla Mirch', b: 'Moong dal chilla + curd', l: 'Shimla mirch paneer + dal + 2 rotis', s: 'Cucumber & carrot sticks + hummus', d: 'Sauteed veggies + sprout chaat' },
            { focus: 'Green Beans', b: 'Fruit smoothie + flaxseeds', l: 'French beans sabzi + chole + rice', s: '2 dates + pumpkin seeds + tea', d: 'Light khichdi + roasted makhana' },
        ];
        return {
            id: `meal_chart_${Date.now()}`,
            title: '7-Day Meal Chart',
            subtitle: '7 days • Personalized daily plan',
            goalFocus: 'Clean Nutrition',
            days: DAY_LIST.map((meta, idx) => ({
                day: meta.day,
                shortDay: meta.shortDay,
                focusTag: fallbackSabzis[idx].focus,
                breakfast: fallbackSabzis[idx].b,
                lunch: fallbackSabzis[idx].l,
                snacks: fallbackSabzis[idx].s,
                dinner: fallbackSabzis[idx].d,
            })),
        };
    }
}
exports.MealChartService = MealChartService;
