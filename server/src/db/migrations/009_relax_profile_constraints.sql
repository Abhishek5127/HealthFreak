-- ==============================================================================
-- HEALTHFREAK: RELAX PROFILES CONSTRAINTS (RULE H2)
-- Migration 009: Separate Migration to Drop NOT NULL on name and Default on height_cm
-- STATUS: DRAFT / PENDING (DO NOT APPLY WITHOUT EXPLICIT USER INSTRUCTION "apply")
-- ==============================================================================

-- 1. DROP NOT NULL CONSTRAINT ON NAME (Allows accounts created before profile setup)
ALTER TABLE profiles ALTER COLUMN name DROP NOT NULL;

-- 2. DROP HARDCODED DEFAULT 170.0 ON HEIGHT_CM (Never invent body data)
ALTER TABLE profiles ALTER COLUMN height_cm DROP DEFAULT;
