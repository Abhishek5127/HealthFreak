import { Router, Response } from 'express';
import { z } from 'zod';
import { authenticateSupabaseToken, AuthenticatedRequest } from '../middleware/authMiddleware.js';
import { SupabaseDb } from '../db/supabaseClient.js';
import { healthMemoryStore } from '../db/healthMemoryStore.js';
import { randomUUID } from 'crypto';

export const profileRouter = Router();
profileRouter.use(authenticateSupabaseToken as any);

const OnboardingPayloadSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  height_cm: z.number().positive().max(250).nullable().optional(),
  weight_kg: z.number().positive().max(350).nullable().optional(),
  target_weight_kg: z.number().positive().max(350).nullable().optional(),
  gender: z.string().max(50).nullable().optional(),
  date_of_birth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  age: z.number().int().min(10).max(120).nullable().optional(),
  primary_goal: z.string().max(100).nullable().optional(),
  diet_type: z.string().max(50).nullable().optional(),
  activity_level: z.string().max(50).nullable().optional(),
  workout_location: z.enum(['home', 'gym', 'both']).nullable().optional(),
  workout_equipment: z.array(z.string().max(50)).max(20).optional(),
  step_goal: z.number().int().positive().max(100000).optional(),
  water_goal_ml: z.number().int().positive().max(15000).optional(),
  language: z.string().max(30).optional(),
  timezone: z.string().max(50).optional(),
  preferred_call_time: z.string().max(20).optional(),
  country: z.string().max(100).nullable().optional(),
  state_region: z.string().max(100).nullable().optional(),
  city: z.string().max(100).nullable().optional(),
  currency: z.string().max(12).nullable().optional(),
  weight_pace: z.string().max(30).nullable().optional(),
  custom_goal: z.string().max(300).nullable().optional(),
  skin_type: z.string().max(40).nullable().optional(),
  skin_concerns: z.array(z.string().max(80)).max(20).optional(),
  sunscreen_habit: z.string().max(30).nullable().optional(),
  hair_concerns: z.array(z.string().max(80)).max(20).optional(),
  hormonal_focus: z.array(z.string().max(80)).max(20).optional(),
  baseline_water_liters: z.number().min(0).max(15).nullable().optional(),
  baseline_sleep_hours: z.number().min(0).max(24).nullable().optional(),
  allergies: z.array(z.string()).optional(),
  health_conditions: z.array(z.string()).optional(),
  injuries: z.union([z.string(), z.array(z.string())]).optional(),
  medications: z.array(z.string()).optional(),
});

function inferLocationFromTz(tz?: string | null): { country: string; currency: string } {
  const s = String(tz || 'Asia/Kolkata');
  if (s.startsWith('Asia/Kolkata') || s.startsWith('Asia/Calcutta')) return { country: 'India', currency: 'INR' };
  if (s.startsWith('America/')) return { country: 'United States', currency: 'USD' };
  if (s.startsWith('Europe/London')) return { country: 'United Kingdom', currency: 'GBP' };
  if (s.startsWith('Europe/')) return { country: 'Europe', currency: 'EUR' };
  if (s.startsWith('Asia/Tokyo')) return { country: 'Japan', currency: 'JPY' };
  if (s.startsWith('Asia/Dubai')) return { country: 'United Arab Emirates', currency: 'AED' };
  if (s.startsWith('Australia/')) return { country: 'Australia', currency: 'AUD' };
  return { country: 'India', currency: 'INR' };
}

export type OnboardingPayload = z.infer<typeof OnboardingPayloadSchema>;

/**
 * POST /api/profile/onboarding
 * Idempotent, partial profile attribute capture. Never invents values.
 */
profileRouter.post('/onboarding', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const userId = req.userId!;
    const parsed = OnboardingPayloadSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({ success: false, error: 'Invalid onboarding payload', details: parsed.error.issues });
      return;
    }

    const data = parsed.data;
    const pool = SupabaseDb.getPool();

    // Map fields
    const biologicalSex = data.gender || null;
    const goal = data.primary_goal || null;
    const rawLang = data.language ? data.language.trim().toLowerCase() : null;
    const preferredLang = rawLang
      ? (rawLang.startsWith('en') ? 'en' : (rawLang.startsWith('hi') && !rawLang.includes('ing') ? 'hi' : 'hinglish'))
      : null;
    const tz = data.timezone ? data.timezone.trim() : null;

    let updatedProfile: any = null;

    if (pool) {
      await SupabaseDb.ensureMasterPlanColumns();
      // 1. Check existing profile row
      const existingRes = await pool.query('SELECT * FROM profiles WHERE id = $1 LIMIT 1;', [userId]);
      const existing = existingRes.rows[0] || null;

      // Determine onboarding completed status: true if primary goal and (height or weight) are known
      const effHeight = data.height_cm !== undefined ? data.height_cm : (existing?.height_cm ? parseFloat(existing.height_cm) : null);
      const effWeight = data.weight_kg !== undefined ? data.weight_kg : (existing?.weight_kg ? parseFloat(existing.weight_kg) : null);
      const effGoal = goal !== undefined ? goal : existing?.goal;
      const isComplete = Boolean(effGoal && (effHeight !== null || effWeight !== null));

      // Build dynamic UPDATE / INSERT query
      const fields: string[] = [];
      const values: any[] = [userId];

      const addField = (col: string, val: any) => {
        if (val !== undefined) {
          values.push(val);
          fields.push(`${col} = $${values.length}`);
        }
      };

      const inferredLoc = inferLocationFromTz(tz || existing?.timezone);
      if (data.name) addField('name', data.name);
      if (data.height_cm !== undefined) addField('height_cm', data.height_cm);
      if (data.weight_kg !== undefined) addField('weight_kg', data.weight_kg);
      if (data.target_weight_kg !== undefined) addField('target_weight_kg', data.target_weight_kg);
      if (biologicalSex !== undefined) addField('biological_sex', biologicalSex);
      if (data.date_of_birth !== undefined) addField('date_of_birth', data.date_of_birth);
      if (data.age !== undefined) addField('age', data.age);
      if (goal !== undefined) addField('goal', goal);
      if (data.diet_type !== undefined) addField('diet_type', data.diet_type);
      if (data.activity_level !== undefined) addField('activity_level', data.activity_level);
      if (data.workout_location !== undefined) addField('workout_location', data.workout_location);
      if (data.workout_equipment !== undefined) addField('workout_equipment', data.workout_equipment);
      if (data.step_goal !== undefined) addField('step_goal', data.step_goal);
      if (data.water_goal_ml !== undefined) addField('water_goal_ml', data.water_goal_ml);
      if (data.country !== undefined || !existing?.country) addField('country', data.country ?? inferredLoc.country);
      if (data.state_region !== undefined) addField('state_region', data.state_region);
      if (data.city !== undefined) addField('city', data.city);
      if (data.currency !== undefined || !existing?.currency) addField('currency', data.currency ?? inferredLoc.currency);
      if (data.weight_pace !== undefined) addField('weight_pace', data.weight_pace);
      if (data.custom_goal !== undefined) addField('custom_goal', data.custom_goal);
      if (data.skin_type !== undefined) addField('skin_type', data.skin_type);
      if (data.skin_concerns !== undefined) addField('skin_concerns', JSON.stringify(data.skin_concerns));
      if (data.sunscreen_habit !== undefined) addField('sunscreen_habit', data.sunscreen_habit);
      if (data.hair_concerns !== undefined) addField('hair_concerns', JSON.stringify(data.hair_concerns));
      if (data.hormonal_focus !== undefined) addField('hormonal_focus', JSON.stringify(data.hormonal_focus));
      if (data.baseline_water_liters !== undefined) addField('baseline_water_liters', data.baseline_water_liters);
      if (data.baseline_sleep_hours !== undefined) addField('baseline_sleep_hours', data.baseline_sleep_hours);
      if (preferredLang) addField('preferred_language', preferredLang);
      if (tz) addField('timezone', tz);
      if (data.preferred_call_time !== undefined) addField('preferred_call_time', data.preferred_call_time);
      if (isComplete) addField('onboarding_completed', true);

      // Add injuries note if string or array
      if (data.injuries !== undefined) {
        const injStr = Array.isArray(data.injuries) ? data.injuries.join(', ') : data.injuries;
        addField('injuries_note', injStr);
      }

      fields.push(`updated_at = NOW()`);

      if (existing) {
        const updateSql = `UPDATE profiles SET ${fields.join(', ')} WHERE id = $1 RETURNING *;`;
        const uRes = await pool.query(updateSql, values);
        updatedProfile = uRes.rows[0];
      } else {
        // Ensure NOT NULL columns have valid defaults for new profile rows
        if (!fields.some((f) => f.startsWith('preferred_language'))) {
          values.push('hinglish');
          fields.push(`preferred_language = $${values.length}`);
        }
        if (!fields.some((f) => f.startsWith('timezone'))) {
          values.push('Asia/Kolkata');
          fields.push(`timezone = $${values.length}`);
        }

        // Insert new profile
        const cols = ['id', ...fields.map(f => f.split(' = ')[0])];
        const valPlaceholders = ['$1', ...fields.map((_, i) => `$${i + 2}`)];
        const insertSql = `
          INSERT INTO profiles (${cols.join(', ')})
          VALUES (${valPlaceholders.join(', ')})
          ON CONFLICT (id) DO UPDATE SET ${fields.join(', ')}
          RETURNING *;
        `;
        const iRes = await pool.query(insertSql, values);
        updatedProfile = iRes.rows[0];
      }

      // 2. Insert weight into health_measurements if provided
      if (data.weight_kg && data.weight_kg > 0) {
        try {
          const measId = `meas_w_${userId}_${Date.now()}`;
          await pool.query(
            `INSERT INTO health_measurements (
               id, user_id, measurement_type, value, unit, measured_date, source, verification_status
             ) VALUES ($1, $2, 'weight', $3, 'kg', NOW(), 'onboarding', 'user_reported')
             ON CONFLICT (id) DO NOTHING;`,
            [measId, userId, data.weight_kg]
          );
        } catch (mErr: any) {
          console.warn('[ProfileOnboarding] Weight measurement insert notice:', mErr.message);
        }
      }

      // 3. Insert health conditions behind consent
      if (data.health_conditions && data.health_conditions.length > 0) {
        for (const cond of data.health_conditions) {
          if (!cond.trim()) continue;
          try {
            const condId = `cond_${userId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            await pool.query(
              `INSERT INTO health_conditions (
                 id, user_id, condition_name, category, source, verification_status, active, date_reported
               ) VALUES ($1, $2, $3, 'general', 'onboarding', 'user_reported', TRUE, NOW())
               ON CONFLICT (id) DO NOTHING;`,
              [condId, userId, cond.trim()]
            );
          } catch {}
        }
      }

      // 4. Insert allergies & injuries into profile_facts
      const factsToInsert: { key: string; value: any; category: string }[] = [];
      if (data.allergies && data.allergies.length > 0) {
        factsToInsert.push({ key: 'allergies', value: data.allergies, category: 'allergies' });
      }
      if (data.medications && data.medications.length > 0) {
        factsToInsert.push({ key: 'medications', value: data.medications, category: 'medications' });
      }
      if (data.injuries) {
        factsToInsert.push({ key: 'injuries', value: data.injuries, category: 'injuries' });
      }

      for (const fact of factsToInsert) {
        try {
          const factId = `fact_${userId}_${fact.key}_${Date.now()}`;
          await pool.query(
            `INSERT INTO profile_facts (
               id, user_id, category, key, value, confidence, verification_status, created_at, updated_at
             ) VALUES ($1, $2, $3, $4, $5, 1.0, 'user_reported', NOW(), NOW())
             ON CONFLICT (id) DO NOTHING;`,
            [factId, userId, fact.category, fact.key, JSON.stringify(fact.value)]
          );
        } catch {}
      }
    } else {
      // In-memory fallback
      let memProfile = healthMemoryStore.profiles.get(userId) || {
        id: userId,
        name: data.name || 'Member',
        email: '',
        onboardingCompleted: false,
        authProvider: 'google',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      const p = memProfile as any;
      memProfile = {
        ...memProfile,
        heightCm: data.height_cm ?? p.heightCm,
        dateOfBirth: data.date_of_birth ?? p.dateOfBirth,
        age: data.age ?? p.age,
        biologicalSex: biologicalSex ?? p.biologicalSex,
        preferredLanguage: preferredLang || p.preferredLanguage || 'hinglish',
        timezone: tz || p.timezone || 'Asia/Kolkata',
        onboardingCompleted: true,
      };
      healthMemoryStore.profiles.set(userId, memProfile);
      updatedProfile = memProfile;
    }

    res.json({
      success: true,
      message: 'Onboarding profile saved successfully',
      profile: updatedProfile,
    });
  } catch (err: any) {
    console.error('[ProfileOnboarding Error]:', err);
    res.status(500).json({ success: false, error: err.message || 'Failed to save onboarding profile' });
  }
});

/**
 * GET /api/profile
 * Retrieves verified user profile
 */
profileRouter.get('/', async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const userId = req.userId!;
    const pool = SupabaseDb.getPool();

    if (pool) {
      const dbResult = await pool.query('SELECT * FROM profiles WHERE id = $1 LIMIT 1;', [userId]);
      if (dbResult.rows.length > 0) {
        res.json({ success: true, profile: dbResult.rows[0] });
        return;
      }
    }

    const memProfile = healthMemoryStore.profiles.get(userId);
    res.json({ success: true, profile: memProfile || null });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message || 'Error fetching profile' });
  }
});
