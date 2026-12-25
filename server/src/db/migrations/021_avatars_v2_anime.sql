-- Migration 021: Bump curated avatars to version '2' (stylized anime fitness portraits in Supabase Storage)
UPDATE public.avatars
SET version = '2', updated_at = NOW()
WHERE id IN ('avatar_1', 'avatar_2', 'avatar_3', 'avatar_4', 'avatar_5', 'avatar_6');
