-- ==============================================================================
-- HEALTHFREAK: MEDICAL & LAB REPORTS STORAGE
-- ==============================================================================

CREATE TABLE IF NOT EXISTS lab_reports (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  report_date TEXT NOT NULL,
  lab_name TEXT NOT NULL DEFAULT 'Uploaded Report',
  file_name TEXT,
  summary TEXT NOT NULL DEFAULT '',
  coach_recommendation TEXT NOT NULL DEFAULT '',
  biomarkers JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lab_reports_user_created
  ON lab_reports (user_id, created_at DESC);
