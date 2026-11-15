-- ==============================================================================
-- HEALTHFREAK: STRUCTURED USER COMMITMENTS & BACKFILL (RULE R4)
-- Migration 008: Dedicated Structured Storage for User Commitments Independent of call_notes
-- STATUS: DRAFT / PENDING (DO NOT APPLY WITHOUT EXPLICIT USER INSTRUCTION "apply")
-- ==============================================================================

-- 1. CREATE USER_COMMITMENTS TABLE WITH UNIQUE SOURCE_NOTE_ID, ISSUE_ID & LIFECYCLE
CREATE TABLE IF NOT EXISTS user_commitments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  call_id TEXT,
  source_note_id TEXT UNIQUE,
  issue_id TEXT,
  commitment TEXT NOT NULL,
  category TEXT DEFAULT 'general',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'abandoned', 'expired')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_user_commitments_user_status ON user_commitments(user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_commitments_issue_id ON user_commitments(issue_id);

-- 2. ROW LEVEL SECURITY (Strict Isolation - No Backdoors)
ALTER TABLE user_commitments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS user_isolation_user_commitments ON user_commitments;
CREATE POLICY user_isolation_user_commitments ON user_commitments
  FOR ALL USING (auth.uid()::text = user_id);

-- 3. TRULY IDEMPOTENT BACKFILL FROM EXISTING call_notes (BOUNDED BY UNIQUE source_note_id)
INSERT INTO user_commitments (user_id, call_id, source_note_id, issue_id, commitment, category, status, created_at, expires_at)
SELECT
  user_id,
  call_id,
  id::text AS source_note_id,
  data->>'issue_id' AS issue_id,
  note,
  COALESCE(data->>'category', 'general'),
  'pending',
  created_at,
  created_at + INTERVAL '7 days' AS expires_at
FROM call_notes
WHERE checkpoint_type = 'commitment_made'
  AND note IS NOT NULL
  AND TRIM(note) != ''
ON CONFLICT (source_note_id) DO NOTHING;
