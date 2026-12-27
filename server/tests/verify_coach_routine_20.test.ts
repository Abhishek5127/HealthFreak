import assert from 'node:assert/strict';
import {
  RoutinePlanStoreService,
  PastPlanImmutableError,
} from '../src/services/routinePlanStoreService.js';
import { CoachActionService } from '../src/services/coachActionService.js';

async function runTests() {
  const userId = 'test_user_routine_suite';
  const todayIso = '2026-12-27';
  const tomorrowIso = RoutinePlanStoreService.addDaysToIso(todayIso, 1);
  const yesterdayIso = RoutinePlanStoreService.addDaysToIso(todayIso, -1);

  // 1. Date resolution (#19)
  assert.equal(RoutinePlanStoreService.resolveTargetDateIso('', todayIso), todayIso, 'Blank date should default to today');
  assert.equal(RoutinePlanStoreService.resolveTargetDateIso('tomorrow', todayIso), tomorrowIso, 'Tomorrow resolution');
  assert.equal(RoutinePlanStoreService.resolveTargetDateIso('yesterday', todayIso, true), yesterdayIso, 'Yesterday resolution');

  // 2. Past-date plan modification guard (#9)
  await assert.rejects(
    async () => {
      await RoutinePlanStoreService.saveDailyMealOverride({
        userId,
        localDate: yesterdayIso,
        todayIso,
        mode: 'all_day',
        meals: [{ name: 'Test Meal' }],
      });
    },
    (err: any) => err instanceof PastPlanImmutableError,
    'Past-date planned meal modification must be blocked'
  );

  await assert.rejects(
    async () => {
      await RoutinePlanStoreService.saveDailyWorkoutOverride({
        userId,
        localDate: yesterdayIso,
        todayIso,
        workoutOverride: { planName: 'Abs', exercises: [] },
      });
    },
    (err: any) => err instanceof PastPlanImmutableError,
    'Past-date planned workout modification must be blocked'
  );

  // Past-date weight logging MUST be allowed (#9)
  const wRes = await RoutinePlanStoreService.logWeightForDate(userId, yesterdayIso, 71.4, 'test');
  assert.equal(wRes.weightKg, 71.4);
  assert.equal(wRes.localDate, yesterdayIso);

  // 3. Single-slot meal swap preserves other slots (#3)
  await RoutinePlanStoreService.saveDailyMealOverride({
    userId,
    localDate: todayIso,
    todayIso,
    mode: 'all_day',
    meals: [
      { meal_type: 'breakfast', name: 'Poha Bowl' },
      { meal_type: 'lunch', name: 'Paneer Tikka Bowl' },
      { meal_type: 'dinner', name: 'Soya Pulao' },
    ],
  });
  const afterSlot = await RoutinePlanStoreService.saveDailyMealOverride({
    userId,
    localDate: todayIso,
    todayIso,
    mode: 'single_slot',
    slot: 'breakfast',
    meals: [{ meal_type: 'breakfast', name: 'Moong Dal Chilla' }],
  });
  assert.equal(afterSlot.meal_slots.breakfast.name, 'Moong Dal Chilla');
  assert.equal(afterSlot.meal_slots.lunch.name, 'Paneer Tikka Bowl');
  assert.equal(afterSlot.recommended_meals.some((m) => m.name === 'Paneer Tikka Bowl'), true);

  // 4. Ambiguous water prompt vs unambiguous water log (#11)
  const bottleRes = await CoachActionService.tryHandleChatMessage({
    userId,
    message: 'I drank 2 bottles of water today',
    cleanHistory: [],
  });
  assert.equal(bottleRes?.handled, true);
  assert.ok(bottleRes?.waterPrompt);
  assert.equal(bottleRes?.waterPrompt?.count, 2);
  assert.equal(bottleRes?.waterPrompt?.options.length, 3);

  const mlRes = await CoachActionService.tryHandleChatMessage({
    userId,
    message: 'I drank 500 ml water just now',
    cleanHistory: [],
  });
  assert.equal(mlRes?.handled, true);
  assert.equal(mlRes?.loggedWater?.addedMl, 500);

  // 5. Distance -> steps without phone (#14)
  const distRes = await CoachActionService.tryHandleChatMessage({
    userId,
    message: 'I walked 2 km but forgot my phone',
    cleanHistory: [],
  });
  assert.equal(distRes?.handled, true);
  assert.equal(distRes?.routineSyncNeeded, true);
  assert.equal(distRes?.actionLink?.cardKind, 'activity');

  // 6. Coffee week backfill (#15)
  const coffeeRes = await CoachActionService.tryHandleChatMessage({
    userId,
    message: 'I have been drinking coffee from last week',
    cleanHistory: [],
  });
  assert.equal(coffeeRes?.handled, true);
  assert.equal(coffeeRes?.routineSyncNeeded, true);
  assert.equal(coffeeRes?.actionLink?.cardKind, 'metabolic_2');

  // 7. Microbiome walnut swap (#17)
  const swapRes = await CoachActionService.tryHandleChatMessage({
    userId,
    message: "I do not have walnuts, recommend an alternative",
    cleanHistory: [],
  });
  assert.equal(swapRes?.handled, true);
  assert.equal(swapRes?.actionLink?.cardKind, 'gut_2');
  const syncBundle = await RoutinePlanStoreService.getRoutineSyncState(userId, todayIso);
  assert.ok(syncBundle.cardState.microbiome_swaps.pl_walnut?.replacementFood);

  // 8. Period tracking (#18)
  const periodRes = await CoachActionService.tryHandleChatMessage({
    userId,
    message: 'Hey my period is going on today',
    cleanHistory: [],
  });
  assert.equal(periodRes?.handled, true);
  assert.equal(periodRes?.actionLink?.cardKind, 'pcos_2');

  // 9. Skin type update (#20)
  const skinRes = await CoachActionService.tryHandleChatMessage({
    userId,
    message: 'I have dry skin',
    cleanHistory: [],
  });
  assert.equal(skinRes?.handled, true);
  assert.equal(skinRes?.actionLink?.cardKind, 'skincare_1');

  // 10. Past-date rejection via chat natural language (#9)
  const pastChat = await CoachActionService.tryHandleChatMessage({
    userId,
    message: 'Change my workout plan for yesterday to abs',
    cleanHistory: [],
  });
  assert.equal(pastChat?.pastDateBlocked, true);

  console.log('ALL_COACH_ROUTINE_20_TESTS_PASSED');
}

runTests().catch((err) => {
  console.error('TEST_FAILED:', err);
  process.exit(1);
});
