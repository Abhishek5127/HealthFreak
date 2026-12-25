-- Migration 022: Transparent-background green Sleep Tracker & Sleep Stats hero illustrations
INSERT INTO public.app_media_assets (asset_key, category, image_url, version, is_active) VALUES
  ('sleep.cardHero', 'sleep', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/sleep/sleep_card_hero.png', '1', TRUE),
  ('sleep.statsHero', 'sleep', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/sleep/sleep_stats_hero.png', '1', TRUE)
ON CONFLICT (asset_key) DO UPDATE SET
  image_url = EXCLUDED.image_url,
  is_active = TRUE,
  updated_at = NOW();
