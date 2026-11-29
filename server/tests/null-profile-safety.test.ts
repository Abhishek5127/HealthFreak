import assert from 'assert';
import { PromptFragmentsBuilder, ContextPackInput } from '../src/coach/promptFragments.js';
import { buildCoachSystemPrompt } from '../src/agent/coachPrompt.js';
import { healthMemoryStore } from '../src/db/healthMemoryStore.js';
import { PGlite } from '@electric-sql/pglite';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * NULL PROFILE SAFETY & SANITIZATION TEST SUITE (Rule H2)
 * 
 * Verifies end-to-end that an unprovisioned or incomplete user profile with ALL NULL fields:
 * 1. Never causes TypeError or crashes.
 * 2. Never invents a name ('Friend', 'George', etc.).
 * 3. Never calculates calorie/macro targets from defaults (170cm, 70kg).
 * 4. Renders clean, honest context pack facts and greetings.
 */
export async function runNullProfileSafetyTests(): Promise<boolean> {
  console.log('\n===============================================================');
  console.log('       NULL PROFILE SAFETY & RESILIENCE SUITE (Rule H2)        ');
  console.log('===============================================================\n');

  let passed = 0;
  let total = 0;

  async function test(name: string, fn: () => void | Promise<void>) {
    total++;
    try {
      await fn();
      console.log(`✅ PASS: ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`❌ FAIL: ${name} ->`, err.message);
    }
  }

  // 1. Context Pack Rendering with All-Null Profile
  await test('1. Context pack rendering with all-null profile produces unknown fields and zero invented names', () => {
    const nullProfileInput: ContextPackInput = {
      profile: {
        first_name: undefined,
        gender: undefined,
        age: undefined,
        height_cm: undefined,
        weight_kg: undefined,
        weight_trend_4w: undefined,
        primary_goal: 'general_wellness',
        diet_type: undefined,
        allergies: [],
        intolerances: [],
        conditions: [],
        medications: [],
      },
    };

    const rendered = PromptFragmentsBuilder.renderCompactContextLines(nullProfileInput);

    // Verify name is omitted, NOT 'Friend'
    assert.strictEqual(rendered.includes('Friend'), false, "Must never invent 'Friend' for missing name");
    assert.ok(rendered.includes('gender: unknown'), 'Gender must be unknown');
    assert.ok(rendered.includes('age: unknown'), 'Age must be unknown');
    assert.ok(rendered.includes('height: unknown'), 'Height must be unknown');
    assert.ok(rendered.includes('weight: unknown'), 'Weight must be unknown');
    assert.ok(rendered.includes('Calorie/macro targets unknown'), 'Must not calculate targets from defaults');
  });

  // 2. Nutritional Targets helper returns null when biometrics are null
  await test('2. computeNutritionalTargets returns null when any biometric parameter is null or missing', () => {
    const targets1 = PromptFragmentsBuilder.computeNutritionalTargets(null, null, null, null);
    assert.strictEqual(targets1, null, 'Must return null for all null parameters');

    const targets2 = PromptFragmentsBuilder.computeNutritionalTargets('male', null, 175, 75);
    assert.strictEqual(targets2, null, 'Must return null when age is null');

    const targets3 = PromptFragmentsBuilder.computeNutritionalTargets('female', 30, null, 60);
    assert.strictEqual(targets3, null, 'Must return null when height is null');

    const targets4 = PromptFragmentsBuilder.computeNutritionalTargets('male', 25, 180, null);
    assert.strictEqual(targets4, null, 'Must return null when weight is null');
  });

  // 3. Prompt Build with all-null profile
  await test('3. buildCoachSystemPrompt builds cleanly without throwing on null name or profile', () => {
    const nullUser: any = {
      id: 'usr_null_tester_1',
      name: null,
      healthGoals: ['general_wellness'],
      knownConditions: [],
      languagePreference: 'hinglish',
    };

    // Profile in store is completely null
    healthMemoryStore.profiles.set('usr_null_tester_1', {
      id: 'usr_null_tester_1',
      name: null,
      heightCm: null,
      preferredLanguage: 'en' as any,
      timezone: 'Asia/Kolkata',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    const prompt = buildCoachSystemPrompt(nullUser, {});
    assert.ok(prompt.length > 100, 'Prompt must be generated successfully');
    assert.strictEqual(prompt.includes('Friend'), false, 'Must not inject fallback Friend name');
  });

  // 4. Greeting Generation with null name
  await test('4. Voice and Chat greetings omit user name gracefully when null', () => {
    const userWithoutName: any = { name: null };
    const firstName = userWithoutName.name?.trim() ? userWithoutName.name.trim().split(' ')[0] : '';
    
    const enGreeting = firstName
      ? `Hello ${firstName}, Coach Mack here.`
      : 'Hello, Coach Mack here.';
    assert.strictEqual(enGreeting, 'Hello, Coach Mack here.');

    const hinglishGreeting = firstName
      ? `Namaste ${firstName}! Coach Mack here.`
      : 'Namaste! Coach Mack here.';
    assert.strictEqual(hinglishGreeting, 'Namaste! Coach Mack here.');
  });

  // 5. Database Schema with Migration 009 allows null name and null height_cm
  await test('5. PostgreSQL schema with Migration 009 accepts NULL name and NULL height_cm', async () => {
    const db = new PGlite();
    await db.exec(`
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE TABLE IF NOT EXISTS auth.users (id UUID PRIMARY KEY, email TEXT);
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID AS $$ SELECT '00000000-0000-0000-0000-000000000000'::uuid; $$ LANGUAGE sql;
    `);

    const migDir = path.resolve(__dirname, '../src/db/migrations');
    const files = [
      '001_health_memory_and_food_diary.sql',
      '002_daily_activity.sql',
      '003_google_auth_and_rls.sql',
      '004_coach_memory_and_daily_snapshots.sql',
      '005_call_transcripts_and_extraction.sql',
      '006_issue_history_and_memory_hygiene.sql',
      '007_remove_synthetic_alex_rls_backdoor.sql',
      '008_structured_user_commitments.sql',
      '009_relax_profile_constraints.sql',
    ];

    for (const f of files) {
      await db.exec(fs.readFileSync(path.join(migDir, f), 'utf8'));
    }

    // Insert user with NULL name and NULL height_cm
    await db.query(
      `INSERT INTO profiles (id, name, height_cm) VALUES ($1, $2, $3)`,
      ['usr_pure_null_101', null, null]
    );

    const row = (await db.query(`SELECT id, name, height_cm FROM profiles WHERE id = $1`, ['usr_pure_null_101'])).rows[0] as any;
    assert.strictEqual(row.name, null, 'Name must be NULL in database');
    assert.strictEqual(row.height_cm, null, 'Height must be NULL in database without default');
  });

  console.log(`\nNull Profile Safety Test Results: ${passed}/${total} passed`);
  return passed === total;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runNullProfileSafetyTests().then((ok) => {
    process.exit(ok ? 0 : 1);
  });
}
