"use strict";
/**
 * HealthFreak Coach Goal Profiles
 * Canonical goal definitions shared by chat, calls, and plan generators.
 * All numeric defaults are named constants marked:
 * TODO: review by a qualified dietitian/trainer.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.GOAL_PROFILES = void 0;
exports.GOAL_PROFILES = {
    weight_gain_muscle: {
        goal: 'weight_gain_muscle',
        label_en: 'Muscle Gain & Strength',
        label_hi: 'मसल गेन और स्ट्रेंथ',
        kpis: ['Weekly weight trend (+0.25 to +0.5 kg/week)', 'Daily protein vs target', 'Strength sessions completed/week'],
        diet_pattern: {
            surplus_or_deficit_kcal: 350, // TODO: review by dietitian (+250 to 400 kcal)
            protein_per_kg_min: 1.6, // TODO: review by dietitian
            protein_per_kg_max: 2.2, // TODO: review by dietitian
            principles: ['Modest caloric surplus', 'Protein distributed across 4-5 meals', 'High carb pre/post workout'],
            suggested_indian_sources: ['Paneer', 'Sattu', 'Dal & Rajma', 'Curd', 'Soy chunks', 'Boiled eggs/chicken (if non-veg)'],
        },
        movement_pattern: {
            home_only: true,
            days_per_week: 4,
            focus: 'Home strength progressions (pushups, bodyweight squats, doorframe rows, pike pushups)',
            progression: 'Tempo control (3s descent), pause reps, unilateral variations',
        },
        lifestyle_levers: ['8 hours sleep for growth hormone recovery', 'Hydration 3L', 'Creatine/Whey (food-first priority)'],
        symptom_tracking: ['Shoulder twinges', 'Lower back soreness', 'Appetite consistency'],
        onboarding_questions: [
            'Do you have any dumbbells or resistance bands at home?',
            'How many meals do you typically eat in a day?',
            'Have you ever had shoulder or lower back pain with lifting?',
        ],
        red_flags: ['Chest pain', 'Severe sudden joint pain', 'Shortness of breath'],
        avoid_list: ['Steroids', 'Prohormones', 'Dirty bulking with deep fried snacks'],
    },
    weight_loss_fat_reduction: {
        goal: 'weight_loss_fat_reduction',
        label_en: 'Fat Loss & Weight Management',
        label_hi: 'फैट लॉस और वेट मैनेजमेंट',
        kpis: ['Weekly weight trend (-0.4 to -0.8 kg/week)', 'Daily calories vs target', 'Daily steps vs 8,000 goal'],
        diet_pattern: {
            surplus_or_deficit_kcal: -400, // TODO: review by dietitian (-300 to -500 kcal, floor 1200F/1500M)
            protein_per_kg_min: 1.2, // TODO: review by dietitian
            protein_per_kg_max: 1.8, // TODO: review by dietitian
            principles: ['Modest consistent deficit', 'High volume vegetables and fiber', 'Low-calorie swap strategies'],
            suggested_indian_sources: ['Moong dal', 'Sprouts', 'Tofu/low-fat paneer', 'Curd', 'Egg whites', 'Besan chilla'],
        },
        movement_pattern: {
            home_only: true,
            days_per_week: 3,
            focus: 'Walking base (8,000 steps) + 3 home resistance circuit days',
            progression: 'Low-impact variants, wall sit, glute bridge, dead-bug',
        },
        lifestyle_levers: ['Post-dinner walking 15 min', 'Early dinner by 8:30 PM', 'Cutting sugary chai'],
        symptom_tracking: ['Knee soreness', 'Evening hunger spikes', 'Energy dips'],
        onboarding_questions: [
            'How many cups of tea or coffee with sugar do you drink daily?',
            'What time do you usually eat dinner?',
            'Any knee or back pain during walking or stairs?',
        ],
        red_flags: ['Severe hunger with dizziness', 'Fainting spells', 'Sudden palpitations'],
        avoid_list: ['Extreme crash fasting', 'Fat burner pills', 'Cutting all carbohydrates'],
    },
    clear_skin_acne: {
        goal: 'clear_skin_acne',
        label_en: 'Clear Skin & Acne Control',
        label_hi: 'क्लीयर स्किन और मुंहासे नियंत्रण',
        kpis: ['Weekly skin comfort score (1-5)', 'AM/PM gentle skincare routine adherence', 'Daily water intake (2.5L+)'],
        diet_pattern: {
            surplus_or_deficit_kcal: 0, // Maintenance
            protein_per_kg_min: 1.0, // TODO: review by dietitian
            protein_per_kg_max: 1.4, // TODO: review by dietitian
            principles: ['Low glycemic load meals', 'Test dairy sensitivity without assumptions', 'High antioxidant greens'],
            suggested_indian_sources: ['Lentil soup', 'Roasted chana', 'Soy milk/almond milk', 'Seeds (chia/flax)', 'Cucumber & citrus'],
        },
        movement_pattern: {
            home_only: true,
            days_per_week: 3,
            focus: 'Moderate aerobic movement and gentle sweat followed by face rinse',
            progression: 'Brisk walking, gentle yoga flows',
        },
        lifestyle_levers: ['Wash face with gentle cleanser after sweat', 'Clean pillowcases twice weekly', 'Do not pick lesions'],
        symptom_tracking: ['Flare-ups after dairy or sugar', 'Redness/irritation'],
        onboarding_questions: [
            'Do you notice worse breakouts after drinking cow milk or eating sweets?',
            'What is your current morning and night skincare routine?',
        ],
        red_flags: ['Cystic painful deep nodules with fever', 'Sudden widespread blistering rash'],
        avoid_list: ['Prescription oral isotretinoin advice', 'Aggressive abrasive scrubs', 'Steroid creams'],
    },
    skincare_glow: {
        goal: 'skincare_glow',
        label_en: 'Healthy Skin Glow & Anti-Aging',
        label_hi: 'स्किन ग्लो और एंटी-एजिंग',
        kpis: ['Hydration goal met (2.5L+)', 'Sleep consistency (7+ hours)', 'Sun protection adherence'],
        diet_pattern: {
            surplus_or_deficit_kcal: 0,
            protein_per_kg_min: 1.0,
            protein_per_kg_max: 1.3,
            principles: ['Colorful vegetables (carotenoids)', 'Omega-3 fatty acids', 'Hydration baseline'],
            suggested_indian_sources: ['Walnuts (if not allergic)', 'Flaxseeds', 'Palak & methi', 'Amla', 'Curd/Buttermilk'],
        },
        movement_pattern: {
            home_only: true,
            days_per_week: 3,
            focus: 'Circulation booster: brisk walking, Suryanamaskar, mobility',
            progression: 'Gentle flow with mindful breathing',
        },
        lifestyle_levers: ['Broad-spectrum sunscreen daily', 'Sleep by 11 PM', 'Hydration tracker'],
        symptom_tracking: ['Skin dryness', 'Puffiness'],
        onboarding_questions: [
            'How much plain water do you drink throughout the day?',
            'Do you wear sunscreen when going out in daytime?',
        ],
        red_flags: ['Irregular changing moles', 'Unexplained skin bleeding or ulceration'],
        avoid_list: ['Unverified whitening serums', 'Over-exfoliation'],
    },
    hormonal_pcos: {
        goal: 'hormonal_pcos',
        label_en: 'PCOS & Hormonal Balance',
        label_hi: 'पीसीओडी और हार्मोन संतुलन',
        kpis: ['Steps and strength sessions completed', 'Low-GI meal consistency', 'Evening stress and sleep check-in'],
        diet_pattern: {
            surplus_or_deficit_kcal: -250, // TODO: review by dietitian
            protein_per_kg_min: 1.3,
            protein_per_kg_max: 1.6,
            principles: ['Low glycemic index carbs', 'Protein at every meal to stabilize insulin', 'Anti-inflammatory herbs'],
            suggested_indian_sources: ['Tofu/besan', 'Sprouts', 'Methi seeds', 'Moong dal', 'Almonds (if not allergic)', 'Quinoa/dalia'],
        },
        movement_pattern: {
            home_only: true,
            days_per_week: 4,
            focus: 'Resistance training (2-3 days) + daily 15-minute post-meal strolls + calming breathwork',
            progression: 'Controlled tempo, minimize cortisol spikes from excessive HIIT',
        },
        lifestyle_levers: ['Post-meal walks (10 min)', 'Caffeine cutoff at 2 PM', 'Spearmint/cinnamon tea'],
        symptom_tracking: ['Afternoon energy crashes', 'Bloating', 'Sugar cravings'],
        onboarding_questions: [
            'Do you experience intense energy crashes after carb-heavy meals?',
            'Has your doctor prescribed Metformin or other medications for PCOS?',
        ],
        red_flags: ['Severe sudden pelvic pain', 'Heavy unceasing bleeding', 'Extreme dizziness'],
        avoid_list: ['Changing prescription hormone doses', 'Extreme fasting regimens'],
    },
    metabolic_energy: {
        goal: 'metabolic_energy',
        label_en: 'Metabolic Fitness & All-Day Energy',
        label_hi: 'मेटाबॉलिक फिटनेस और एनर्जी',
        kpis: ['Steps consistency (7,000+ daily)', 'Meal regularity & protein breakfast', 'Afternoon energy stability score'],
        diet_pattern: {
            surplus_or_deficit_kcal: 0,
            protein_per_kg_min: 1.2,
            protein_per_kg_max: 1.5,
            principles: ['Avoid naked refined carbs', 'Pair carbs with protein and fat', 'Hydrate before caffeinating'],
            suggested_indian_sources: ['Eggs/paneer breakfast', 'Sprouts salad', 'Dalia with dal', 'Curd & nuts'],
        },
        movement_pattern: {
            home_only: true,
            days_per_week: 4,
            focus: 'Brisk walking (7,000 steps) + 2 home resistance circuits',
            progression: 'Bodyweight squats, pushups, mobility',
        },
        lifestyle_levers: ['10-minute walk after lunch', 'Cut refined sugar in tea', 'Consistent morning sunlight'],
        symptom_tracking: ['3 PM brain fog', 'Post-lunch sleepiness'],
        onboarding_questions: [
            'Do you feel drained or sleepy right after lunch?',
            'What does your typical breakfast look like?',
        ],
        red_flags: ['Chronic fatigue lasting >3 weeks', 'Chest fluttering / palpitations', 'Unexplained syncope'],
        avoid_list: ['Energy drinks with excessive caffeine', 'Skipping meals to compensate for fatigue'],
    },
    mindful_rest: {
        goal: 'mindful_rest',
        label_en: 'Mindful Rest & Stress Relief',
        label_hi: 'माइंडफुल रेस्ट और तनाव मुक्ति',
        kpis: ['Sleep duration (7-8 hours)', 'Evening screen cutoff adherence', 'Mindful breathing session completion'],
        diet_pattern: {
            surplus_or_deficit_kcal: 0,
            protein_per_kg_min: 1.0,
            protein_per_kg_max: 1.3,
            principles: ['Light dinner 3 hours before bed', 'No caffeine after 3 PM', 'Magnesium-rich foods'],
            suggested_indian_sources: ['Warm spiced turmeric milk (or almond milk)', 'Pumpkin seeds', 'Moong khichdi', 'Bananas'],
        },
        movement_pattern: {
            home_only: true,
            days_per_week: 4,
            focus: 'Gentle mobility, restorative yoga (Balasana, Viparita Karani), Anulom Vilom',
            progression: 'Calming parasympathetic activation; avoid late-night intense HIIT',
        },
        lifestyle_levers: ['Screens off 45 min before sleep', 'Box breathing (4-4-4-4)', 'Dim evening lights'],
        symptom_tracking: ['Sleep latency (time to fall asleep)', 'Racing thoughts', 'Morning grogginess'],
        onboarding_questions: [
            'What time do you usually turn off your screens at night?',
            'How long does it take you to fall asleep once you get into bed?',
        ],
        red_flags: ['Severe clinical depression cues', 'Thoughts of self-harm (Trigger Tele-MANAS 14416)'],
        avoid_list: ['High intensity late workouts', 'Self-medicating with sedatives'],
    },
    gut_health: {
        goal: 'gut_health',
        label_en: 'Gut Health & Digestion',
        label_hi: 'गट हेल्थ और पाचन',
        kpis: ['Digestive comfort days/week', 'Water intake (2.5L+)', 'Dinner timing (before 8:30 PM)'],
        diet_pattern: {
            surplus_or_deficit_kcal: 0,
            protein_per_kg_min: 1.1,
            protein_per_kg_max: 1.4,
            principles: ['Gradual fiber increase', 'Fermented foods (curd, buttermilk if tolerated)', 'Chew thoroughly'],
            suggested_indian_sources: ['Moong dal khichdi', 'Curd/chaas (lactose-free if intolerant)', 'Papaya', 'Cooked vegetables'],
        },
        movement_pattern: {
            home_only: true,
            days_per_week: 3,
            focus: 'Digestive yoga (Vajrasana after meals, Pawanmuktasana, gentle spinal twists)',
            progression: 'Post-meal 10-minute relaxed stroll',
        },
        lifestyle_levers: ['Vajrasana 5 min after meals', 'Dinner at least 2.5 hours before sleep', 'Sip water slowly'],
        symptom_tracking: ['Bloating', 'Acidity', 'Constipation frequency'],
        onboarding_questions: [
            'Do you frequently experience bloating, gas, or acidity after meals?',
            'Have you been diagnosed with lactose intolerance, IBS, or celiac disease?',
        ],
        red_flags: ['Blood in stool or black tarry stool', 'Severe unexplained weight loss', 'Severe persistent abdominal pain'],
        avoid_list: ['Extreme laxative overuse', 'Sudden massive raw fiber dumps without water'],
    },
    none: {
        goal: 'none',
        label_en: 'General Wellness & Discovery',
        label_hi: 'सामान्य स्वास्थ्य और खोज',
        kpis: ['Daily steps (6,000-8,000)', 'Basic hydration (2.5L)', 'Consistent meal logging'],
        diet_pattern: {
            surplus_or_deficit_kcal: 0,
            protein_per_kg_min: 1.0,
            protein_per_kg_max: 1.3,
            principles: ['Balanced home meals with protein and vegetables', 'Regular meal timing', 'Adequate hydration'],
            suggested_indian_sources: ['Dal', 'Paneer/eggs', 'Roti', 'Seasonal vegetables', 'Curd'],
        },
        movement_pattern: {
            home_only: true,
            days_per_week: 3,
            focus: 'Daily brisk walking and starter home mobility',
            progression: '15-20 minutes daily movement',
        },
        lifestyle_levers: ['Daily walking habit', 'Hydration', 'Consistent sleep schedule'],
        symptom_tracking: ['Energy', 'Mood'],
        onboarding_questions: [
            'What is your main health priority right now—weight, energy, fitness, or sleep?',
        ],
        red_flags: ['Any acute pain or chest discomfort'],
        avoid_list: ['Unsupervised extreme diets'],
    },
};
