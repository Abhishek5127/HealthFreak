import { ChatMessage } from '../types';

export const initialCoachMessages: ChatMessage[] = [];

export const coachResponses: Record<string, { text: string; suggestions: string[]; actionLink?: { type: 'open_plan' | 'open_checkin'; label: string } }> = {
  'help me plan my day': {
    text: "Here is your optimal rhythm for today:\n\n1. Morning: Completed Surya Namaskar & Moong Bowl\n2. 1:30 PM: Balanced lunch (fiber first: cucumber salad, then dal & subzi)\n3. 4:00 PM: Pre-workout fuel (dates & walnuts)\n4. 5:00 PM: Strength & Sweat Yoga (45m)\n5. 7:30 PM: Light high-protein dinner (Methi Thepla with A2 curd)\n6. 10:00 PM: Digital sunset & warm turmeric milk",
    suggestions: ['Start workout now', 'Log my lunch', 'Adjust timings'],
    actionLink: {
      type: 'open_plan',
      label: 'Open Full Routine',
    },
  },
  'suggest a balanced dinner': {
    text: "For tonight's metabolic-friendly dinner, try:\n\n🍛 Warm Moong & Quinoa Khichdi loaded with grated zucchini, carrots, and cumin-tempered ghee.\n🥗 Side of lightly sauteed paneer or tofu (100g) with chat masala.\n\nThis gives you 24g clean protein, low glycemic impact, and soothing digestive warmth before bedtime.",
    suggestions: ['Add to my plan', 'Swap paneer for vegan option', 'How many calories?'],
    actionLink: {
      type: 'open_plan',
      label: 'Add to Dinner Plan',
    },
  },
  'how to lower insulin spikes?': {
    text: "Here are 3 research-backed golden rules:\n\n1. 'Clothes on your carbs': Never eat refined carbs alone. Always pair them with dietary fiber, protein, or good fats.\n2. Order of eating: Start your meal with greens/fiber, then protein, and finish with grains.\n3. The 10-Minute Post-Meal Stroll: Light walking immediately after food prompts muscle GLUT4 receptors to absorb glucose without triggering large insulin surges.",
    suggestions: ['Remind me to walk after lunch', 'Check my energy check-in', 'Explain HbA1c'],
    actionLink: {
      type: 'open_checkin',
      label: 'Log Current Energy',
    },
  },
};

