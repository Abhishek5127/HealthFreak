-- Migration 019: Curated 6 low-space high-quality portrait avatars hosted in Supabase Storage & fetched from DB
CREATE TABLE IF NOT EXISTS public.avatars (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  tag TEXT NOT NULL,
  color TEXT NOT NULL,
  image_url TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.avatars (id, name, tag, color, image_url, sort_order, is_active) VALUES
  ('avatar_1', 'Vanguard', 'Strength', '#FF6243', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/avatars/avatar_1.webp', 1, TRUE),
  ('avatar_2', 'Aria', 'Running', '#52C480', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/avatars/avatar_2.webp', 2, TRUE),
  ('avatar_3', 'Kairo', 'Endurance', '#FF715F', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/avatars/avatar_3.webp', 3, TRUE),
  ('avatar_4', 'Milo', 'Mindfulness', '#68BF7B', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/avatars/avatar_4.webp', 4, TRUE),
  ('avatar_5', 'Nova', 'Agility', '#F5C542', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/avatars/avatar_5.webp', 5, TRUE),
  ('avatar_6', 'Titan', 'Discipline', '#D99B52', 'https://tzeojqnsumumdazvwveo.supabase.co/storage/v1/object/public/app-assets/avatars/avatar_6.webp', 6, TRUE)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name,
  tag = EXCLUDED.tag,
  color = EXCLUDED.color,
  image_url = EXCLUDED.image_url,
  sort_order = EXCLUDED.sort_order,
  is_active = EXCLUDED.is_active,
  updated_at = NOW();

-- Ensure only the 6 curated avatars are active
UPDATE public.avatars SET is_active = FALSE WHERE id NOT IN ('avatar_1','avatar_2','avatar_3','avatar_4','avatar_5','avatar_6');

GRANT SELECT ON public.avatars TO anon, authenticated;
