-- Migration 020: Unified database-driven media assets & version sync manifest
ALTER TABLE public.avatars
  ADD COLUMN IF NOT EXISTS version TEXT NOT NULL DEFAULT '1';

CREATE TABLE IF NOT EXISTS public.app_media_assets (
  asset_key TEXT PRIMARY KEY,
  category TEXT NOT NULL,
  image_url TEXT NOT NULL,
  version TEXT NOT NULL DEFAULT '1',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE OR REPLACE FUNCTION public.touch_media_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.image_url IS DISTINCT FROM OLD.image_url
     OR NEW.version IS DISTINCT FROM OLD.version
     OR NEW.is_active IS DISTINCT FROM OLD.is_active THEN
    NEW.updated_at = NOW();
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_avatars_touch_updated_at ON public.avatars;
CREATE TRIGGER trg_avatars_touch_updated_at
  BEFORE UPDATE ON public.avatars
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_media_updated_at();

DROP TRIGGER IF EXISTS trg_app_media_touch_updated_at ON public.app_media_assets;
CREATE TRIGGER trg_app_media_touch_updated_at
  BEFORE UPDATE ON public.app_media_assets
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_media_updated_at();

INSERT INTO public.app_media_assets (asset_key, category, image_url, version, is_active) VALUES
  ('mood.energized', 'mood', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/user-mood/electrified-goat-power-pose.png', '1', TRUE),
  ('mood.lowEnergy', 'mood', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/user-mood/exhausted-sloth-on-yellow-beanbag.png', '1', TRUE),
  ('mood.balanced', 'mood', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/user-mood/laughing-horse-balancing-a-barbell.png', '1', TRUE),
  ('mood.calm', 'mood', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/user-mood/mystic-black-cat-meditation-pose.png', '1', TRUE),
  ('mood.tense', 'mood', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/user-mood/stressed-out-squirrel-sticker.png', '1', TRUE),
  ('food_scan.card', 'food_scan', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/food-scan/foodscan.png', '1', TRUE),
  ('logo.mascotGif', 'logo', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/logo/healthfreak-logo.gif', '1', TRUE),
  ('login_ui.fitnessDoodle', 'login_ui', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/login-ui/healthfreak-fitness-doodle-wallpaper.png', '1', TRUE),
  ('login_ui.nutritionCollage', 'login_ui', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/login-ui/healthfreak-nutrition-doodle-collage.png', '1', TRUE),
  ('login_ui.neonCallDoodle', 'login_ui', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/login-ui/neon-healthfreak-call-doodle-wallpaper.png', '1', TRUE),
  ('primary_goal.skinnyToStrong', 'primary_goal', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/primary-goals/skinny-to-strong-fitness-transformation.png', '1', TRUE),
  ('primary_goal.healthyTransformation', 'primary_goal', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/primary-goals/healthy-transformation-journey.png', '1', TRUE),
  ('primary_goal.cutePastelSkincare', 'primary_goal', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/primary-goals/cute-pastel-skincare-routine-duo.png', '1', TRUE),
  ('primary_goal.beforeAfterWellness', 'primary_goal', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/primary-goals/before-and-after-wellness-glow-up.png', '1', TRUE),
  ('primary_goal.hairLossWorries', 'primary_goal', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/primary-goals/hair-loss-worries-with-a-healthfreak-mirror.png', '1', TRUE),
  ('primary_goal.hormoneBalance', 'primary_goal', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/primary-goals/hormone-balance-before-and-after.png', '1', TRUE),
  ('primary_goal.cheerfulChibiStretch', 'primary_goal', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/primary-goals/cheerful-chibi-side-stretch-duo.png', '1', TRUE),
  ('primary_goal.mindfulWellness', 'primary_goal', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/primary-goals/mindful-wellness-with-healthfreak.png', '1', TRUE),
  ('primary_goal.gutPainToGlow', 'primary_goal', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/primary-goals/from-gut-pain-to-healthy-glow.png', '1', TRUE),
  ('primary_goal.cozyMentalWellness', 'primary_goal', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/primary-goals/cozy-mental-wellness-counseling-scene.png', '1', TRUE),
  ('primary_goal.fitnessTransformation', 'primary_goal', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/primary-goals/healthfreak-fitness-transformation.png', '1', TRUE)
ON CONFLICT (asset_key) DO NOTHING;

GRANT SELECT ON public.app_media_assets TO anon, authenticated;
