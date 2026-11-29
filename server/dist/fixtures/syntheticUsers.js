"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SYNTHETIC_USER_RAHUL_ID = exports.SYNTHETIC_USER_PRIYA_ID = exports.SYNTHETIC_USER_ALEX_ID = void 0;
exports.seedSyntheticUsersForDb = seedSyntheticUsersForDb;
exports.seedSyntheticMemoryAlex = seedSyntheticMemoryAlex;
exports.seedSyntheticMemoryPriya = seedSyntheticMemoryPriya;
exports.SYNTHETIC_USER_ALEX_ID = 'usr_synthetic_alex';
exports.SYNTHETIC_USER_PRIYA_ID = 'usr_synthetic_priya';
exports.SYNTHETIC_USER_RAHUL_ID = 'usr_synthetic_rahul';
/**
 * Seeds synthetic users and in-memory mock state for test fixtures.
 * Only loaded and executed in test mode (NODE_ENV !== 'production').
 */
function seedSyntheticUsersForDb(dbInstance) {
    // 1. Alex - Hinglish speaker, mild knee soreness
    const alex = {
        id: exports.SYNTHETIC_USER_ALEX_ID,
        name: 'Alex Sharma',
        phone: '+919876543210',
        languagePreference: 'hinglish',
        callingConsent: true,
        consentTimestamp: new Date().toISOString(),
        optedOut: false,
        preferredCallHourIST: 10,
        healthGoals: ['Weight management', 'Cardiovascular endurance'],
        knownConditions: ['patellofemoral_knee_pain', 'sedentary_desk_job'],
        currentEnergyLevel: 'moderate',
    };
    dbInstance.users.set(alex.id, alex);
    const alexMem = new Map();
    alexMem.set('preferred_workout_time', {
        key: 'preferred_workout_time',
        value: 'morning 7 AM',
        confidence: 0.95,
        lastUpdated: new Date().toISOString(),
    });
    alexMem.set('joint_pain', {
        key: 'joint_pain',
        value: 'right knee soreness after high impact jumping',
        confidence: 0.9,
        lastUpdated: new Date().toISOString(),
    });
    dbInstance.userMemory.set(alex.id, alexMem);
    const alexPlan = {
        id: 'plan_alex_v1',
        userId: alex.id,
        version: 1,
        status: 'active',
        title: 'Low-Impact Metabolic Foundation',
        overview: 'Joint-friendly functional mobility and steady cardio without high-impact squats.',
        dailyCalories: 2100,
        waterIntakeMl: 3000,
        safetyConstraints: ['No jumping squats', 'No high-impact burpees', 'Low-impact plyometrics only'],
        generatedAt: new Date(Date.now() - 86400000 * 3).toISOString(),
        confirmedAt: new Date(Date.now() - 86400000 * 3).toISOString(),
        clinicalReviewStatus: 'approved',
        items: [
            { id: 'item_1', name: 'Oatmeal & Almond Milk Bowl', category: 'nutrition', timing: '8:30 AM', details: 'With chia seeds and unsweetened protein' },
            { id: 'item_2', name: 'Glute & Quadriceps Isometric Activation', category: 'movement', timing: '9:30 AM', details: '15 mins bodyweight wall sits and glute bridges' },
            { id: 'item_3', name: 'Grilled Paneer Salad', category: 'nutrition', timing: '1:30 PM', details: 'Mixed greens, olive oil, lemon dressing' },
            { id: 'item_4', name: 'Evening Brisk Walk', category: 'movement', timing: '6:30 PM', details: '30 mins low-intensity outdoor walking' },
        ],
    };
    dbInstance.plans.set(alex.id, [alexPlan]);
    // 2. Priya - Hindi speaker with hormonal wellness focus
    const priya = {
        id: exports.SYNTHETIC_USER_PRIYA_ID,
        name: 'Priya Patel',
        phone: '+919812345678',
        languagePreference: 'hi',
        callingConsent: true,
        consentTimestamp: new Date().toISOString(),
        optedOut: false,
        preferredCallHourIST: 17,
        healthGoals: ['Hormonal balance', 'Deep sleep restoration'],
        knownConditions: ['pcos_tendency', 'cortisol_evening_spikes'],
        currentEnergyLevel: 'low',
    };
    dbInstance.users.set(priya.id, priya);
    // 3. Rahul - English speaker, NO calling consent
    const rahul = {
        id: exports.SYNTHETIC_USER_RAHUL_ID,
        name: 'Rahul Verma',
        phone: '+919900112233',
        languagePreference: 'en',
        callingConsent: false,
        consentTimestamp: new Date().toISOString(),
        optedOut: false,
        preferredCallHourIST: 11,
        healthGoals: ['Muscle hypertrophy'],
        knownConditions: [],
        currentEnergyLevel: 'energized',
    };
    dbInstance.users.set(rahul.id, rahul);
}
function seedSyntheticMemoryAlex(store) {
    const userId = exports.SYNTHETIC_USER_ALEX_ID;
    const now = new Date();
    store.profiles.set(userId, {
        id: userId,
        name: 'Alex Sharma',
        dateOfBirth: '1992-06-15',
        age: 32,
        heightCm: 178,
        biologicalSex: 'male',
        preferredLanguage: 'hinglish',
        timezone: 'Asia/Kolkata',
        location: 'Bengaluru, India',
        occupation: 'Software Architect (Desk Bound)',
        createdAt: new Date(now.getTime() - 86400000 * 35).toISOString(),
        updatedAt: now.toISOString(),
    });
    store.userPreferences.set(userId, {
        id: 'pref_alex',
        userId,
        dietaryType: 'eggetarian',
        foodDislikes: ['karela', 'raw onions'],
        foodRestrictions: ['moderate sodium'],
        culturalPreferences: ['North Indian', 'Quick weekday breakfasts'],
        preferredMealTimes: {
            breakfast: '08:30',
            lunch: '13:30',
            dinner: '20:30',
        },
        preferredExerciseTypes: ['Walking', 'Low-impact mobility', 'Swimming'],
        preferredCoachTone: 'encouraging',
        reminderPreferences: {
            morningCheckin: true,
            mealReminders: true,
            eveningReview: true,
        },
        cookingAvailability: 'self_daily',
        exerciseAvailability: '30 mins mornings',
        foodBudgetTier: 'moderate',
        availableEquipment: ['Resistance bands', 'Yoga mat'],
        createdAt: new Date(now.getTime() - 86400000 * 35).toISOString(),
        updatedAt: now.toISOString(),
    });
    store.userGoals.set(userId, [
        {
            id: 'goal_alex_1',
            userId,
            goalCategory: 'weight_loss',
            targetDescription: 'Gradual fat loss and core strength without knee irritation',
            priority: 1,
            status: 'active',
            createdAt: now.toISOString(),
            updatedAt: now.toISOString(),
        },
        {
            id: 'goal_alex_2',
            userId,
            goalCategory: 'metabolic_fitness',
            targetDescription: 'Increase daily protein intake to 100g+',
            priority: 2,
            status: 'active',
            createdAt: now.toISOString(),
            updatedAt: now.toISOString(),
        },
    ]);
    store.healthConditions.set(userId, [
        {
            id: 'hc_alex_knee',
            userId,
            conditionName: 'patellofemoral_knee_pain',
            category: 'musculoskeletal',
            verificationStatus: 'user_reported',
            dateReported: new Date(now.getTime() - 86400000 * 30).toISOString(),
            clinicalNotes: 'Mild soreness under right patella during deep unassisted squats or high impact jumping.',
            source: 'voice_report',
            confidence: 0.95,
            active: true,
        },
        {
            id: 'hc_alex_desk',
            userId,
            conditionName: 'sedentary_desk_job',
            category: 'other',
            verificationStatus: 'user_confirmed',
            dateReported: new Date(now.getTime() - 86400000 * 30).toISOString(),
            source: 'user_intake',
            confidence: 1.0,
            active: true,
        },
    ]);
    const measurements = [];
    for (let i = 30; i >= 0; i -= 5) {
        const d = new Date(now.getTime() - 86400000 * i);
        measurements.push({
            id: `meas_alex_${i}`,
            userId,
            measurementType: 'weight_kg',
            value: 82.5 - (30 - i) * 0.08,
            unit: 'kg',
            measuredDate: d.toISOString(),
            source: 'user_entered',
            verificationStatus: 'user_reported',
        });
    }
    store.healthMeasurements.set(userId, measurements);
    store.userConsents.set(userId, {
        id: 'consent_alex',
        userId,
        voiceProcessingConsent: true,
        transcriptRetentionConsent: true,
        healthDataUseConsent: true,
        outboundCallingConsent: true,
        voiceRecordingConsent: false,
        consentGivenAt: new Date(now.getTime() - 86400000 * 35).toISOString(),
        lastUpdatedAt: now.toISOString(),
    });
    store.seedThirtyDaysOfMeals(userId, now);
    store.profileFacts.set(userId, [
        {
            id: 'fact_alex_knee',
            userId,
            category: 'injury',
            key: 'knee_discomfort_trigger',
            value: 'Right knee aches after jumping or high impact squats',
            confidence: 0.95,
            verificationStatus: 'user_confirmed',
            effectiveFrom: new Date(now.getTime() - 86400000 * 20).toISOString(),
            createdAt: new Date(now.getTime() - 86400000 * 20).toISOString(),
            updatedAt: now.toISOString(),
        },
        {
            id: 'fact_alex_routine',
            userId,
            category: 'routine',
            key: 'preferred_workout_time',
            value: 'Morning 7:00 AM before work meetings',
            confidence: 0.95,
            verificationStatus: 'user_reported',
            effectiveFrom: new Date(now.getTime() - 86400000 * 25).toISOString(),
            createdAt: new Date(now.getTime() - 86400000 * 25).toISOString(),
            updatedAt: now.toISOString(),
        },
    ]);
}
function seedSyntheticMemoryPriya(store) {
    const userId = exports.SYNTHETIC_USER_PRIYA_ID;
    const now = new Date();
    store.profiles.set(userId, {
        id: userId,
        name: 'Priya Patel',
        dateOfBirth: '1995-11-20',
        age: 29,
        heightCm: 162,
        biologicalSex: 'female',
        preferredLanguage: 'hi',
        timezone: 'Asia/Kolkata',
        location: 'Ahmedabad, India',
        occupation: 'Graphic Designer',
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
    });
    store.userConsents.set(userId, {
        id: 'consent_priya',
        userId,
        voiceProcessingConsent: true,
        transcriptRetentionConsent: true,
        healthDataUseConsent: true,
        outboundCallingConsent: true,
        voiceRecordingConsent: false,
        consentGivenAt: now.toISOString(),
        lastUpdatedAt: now.toISOString(),
    });
    store.healthConditions.set(userId, [
        {
            id: 'hc_priya_pcos',
            userId,
            conditionName: 'pcos_tendency',
            category: 'hormonal',
            verificationStatus: 'user_reported',
            dateReported: now.toISOString(),
            source: 'user_intake',
            confidence: 0.9,
            active: true,
        },
    ]);
    store.seedThirtyDaysOfMeals(userId, now);
}
