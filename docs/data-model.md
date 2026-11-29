# HealthFreak Data Model & Canonical Entity Store

## Overview & Architecture Principles

To eliminate fragmented, overlapping, and disjoint tables (e.g. `daily_activity` vs `daily_health_snapshots`, unauthenticated endpoints, parallel nutrition models), HealthFreak adheres to a single **Canonical Store** principle:
1. **One Canonical Home Per Datum**: Every health metric, user attribute, event, and summary has exactly one authoritative database table.
2. **Local Calendar Date Integrity**: All daily metrics use `local_date` as a calendar string (`YYYY-MM-DD`) validated against `profiles.timezone`. Dates are never converted through `Date.toISOString()` on client or server. PostgreSQL DATE type parser (OID 1082) returns raw strings.
3. **Idempotent Upsert & Greatest Semantics**: Metric sync is idempotent. Cumulative day counters (steps) use `GREATEST(existing, incoming)`. Increment counters (water) use idempotent client-generated event IDs.
4. **Strict RLS & Privacy**: Every table enforces Row Level Security (`auth.uid()::text = user_id`). Backend service operations run with verified authentication tokens.

---

## Canonical Data Homes

| Health Datum | Canonical Table | Key Columns | Write Path | Coach Read Path |
| :--- | :--- | :--- | :--- | :--- |
| **User Profile & Onboarding** | `public.profiles` | `id`, `name`, `height_cm`, `weight_kg`, `target_weight_kg`, `biological_sex`, `age`, `date_of_birth`, `goal`, `diet_type`, `activity_level`, `step_goal`, `water_goal_ml`, `preferred_language`, `timezone`, `preferred_call_time`, `onboarding_completed` | `POST /api/profile/onboarding` | `CoachContextService.getProfile()` |
| **Allergies & Conditions** | `public.health_conditions` | `id`, `user_id`, `condition_name`, `category`, `clinical_notes`, `active` | `POST /api/profile/onboarding` (behind consent) | `CoachContextService.getHealthConditions()` |
| **Medical / Injury Facts** | `public.profile_facts` | `id`, `user_id`, `category`, `key`, `value`, `confidence` | `POST /api/profile/onboarding` (behind consent) | `CoachContextService.getProfileFacts()` |
| **Weight & Measurements** | `public.health_measurements` | `id`, `user_id`, `measurement_type` ('weight'), `value`, `unit` ('kg'), `measured_date` | `POST /api/profile/onboarding`, `POST /api/health/sync` | `CoachContextService.getWeightHistory()` |
| **Daily Health Snapshot** | `public.daily_health_snapshots` | `id`, `user_id`, `local_date` (UNIQUE), `steps`, `step_goal`, `water_ml`, `calories_in`, `calorie_target`, `protein_g`, `carbs_g`, `fat_g`, `fiber_g`, `workouts_done`, `weight_kg`, `active_minutes`, `mood`, `plan_day_completed`, `source` | `POST /api/health/sync` (bulk outbox), `POST /api/health/daily-sync` | `CoachContextService.getDailySnapshots()` |
| **Water Intake Events** | `public.water_intake_logs` | `id` (client event ID), `user_id`, `local_date`, `amount_ml`, `logged_at` | `POST /api/health/sync` (event_type: 'water_delta') | Rolled into `daily_health_snapshots.water_ml` |
| **Meals & Nutrition** | `public.meals`<br>`public.meal_items`<br>`public.meal_nutrients` | `id`, `user_id`, `consumption_date`, `meal_category`, `total_nutrients` | `POST /api/meals` | `CoachContextService.getRecentMeals()` |
| **Daily Nutrition Summary** | `public.daily_nutrition_summaries` | `id`, `user_id`, `local_date` (UNIQUE), `calories_total`, `protein_total`, `carbs_total`, `fat_total`, `fiber_total`, `meal_count` | Recomputed on meal sync & daily rollup | `CoachContextService.getNutritionSummaries()` |
| **Workouts / Exercises** | `public.activity_logs`<br>`public.plan_item_logs` | `id`, `user_id`, `local_date`, `activity_type`, `duration_minutes`, `intensity`, `calories_burned`, `notes`, `completed_at` | `POST /api/health/sync` (event_type: 'exercise_completed') | Counted into `workouts_done` & coach context |
| **Sleep Sessions** | `public.sleep_logs` | `id`, `user_id`, `local_date`, `bed_time`, `wake_time`, `duration_hours`, `quality_rating` | `POST /api/health/sync` (event_type: 'sleep_session') | `CoachContextService.getSleepHistory()` |
| **Daily Mood Check-in** | `public.daily_checkins` | `id`, `user_id`, `local_date` (UNIQUE), `energy_score`, `mood`, `symptoms_reported`, `notes` | `POST /api/health/sync` (event_type: 'mood_checkin') | `CoachContextService.getTodayMood()` |
| **Clinical Issues / Pains** | `public.user_issues` | `id`, `user_id`, `title`, `category`, `description`, `severity`, `status` ('open'\|'resolved'), `notes` | Extracted from chat & calls | `CoachContextService.getOpenIssues()` |
| **Period Summaries** | `public.health_period_summaries` | `id`, `user_id`, `period_type` ('week'\|'month'), `period_start`, `period_end`, `days_in_period`, `days_with_data`, `steps_total`, `steps_avg_per_active_day`, `step_goal_days_hit`, `best_day_date`, `best_day_steps`, `water_total_ml`, `water_avg_ml`, `water_goal_days_hit`, `calories_total`, `protein_total`, `workouts_count`, `active_minutes_total`, `weight_start_kg`, `weight_end_kg`, `weight_min_kg`, `weight_max_kg`, `weight_change_kg`, `mood_counts`, `finalized_at` | Rollup Job / `ensureSummaries()` | Progress UI, Achievements Engine, Coach Pack |

---

## Retention Policy & Rolling Window

1. **Daily Raw Rows**: Kept for `DAILY_RETENTION_DAYS` (default: 35 days, configurable via env).
2. **Weekly & Monthly Summaries**: Kept permanently in `health_period_summaries`, `weekly_nutrition_summaries`, `monthly_nutrition_summaries`.
3. **Weigh-ins**: Kept permanently in `health_measurements`.
4. **Call Transcripts**: Kept per the keep-last-3 completed calls rule.
5. **Deletion Guard**: Deletion of daily rows only occurs when `RETENTION_DELETE_ENABLED=true` AND enclosing period summaries are finalized, verified, and checksum-matched.
