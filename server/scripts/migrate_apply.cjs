#!/usr/bin/env node

/**
 * HealthFreak Database Migration Apply Wrapper (Rule X3)
 * Safe cross-platform Node.js runner for applying migrations 005 - 009.
 *
 * Usage:
 *   # Dry-run validation (default):
 *   npm --prefix server run migrate:apply -- --target staging
 *   npm --prefix server run migrate:apply -- --target production
 *
 *   # Real apply (requires explicit --apply AND typing project ref):
 *   npm --prefix server run migrate:apply -- --target staging --apply
 *   npm --prefix server run migrate:apply -- --target production --apply
 */

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { execSync } = require('child_process');
const { Pool } = require('pg');

// Parse CLI arguments
const args = process.argv.slice(2);
let target = 'staging';
let isApply = false;
let cliProjectRef = null;
let customConnString = null;
let isScratchMode = false;

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--target' && args[i + 1]) {
    target = args[i + 1].toLowerCase();
  } else if (args[i] === '--apply') {
    isApply = true;
  } else if (args[i] === '--project-ref' && args[i + 1]) {
    cliProjectRef = args[i + 1];
  } else if (args[i] === '--connection-string' && args[i + 1]) {
    customConnString = args[i + 1];
  } else if (args[i] === '--scratch') {
    isScratchMode = true;
    target = 'scratch';
  }
}

// Load environment variables
const envPath = path.resolve(__dirname, '../.env');
if (fs.existsSync(envPath)) {
  require('dotenv').config({ path: envPath });
}

console.log('===============================================================');
console.log('       HEALTHFREAK DATABASE MIGRATION APPLY WRAPPER (X3)       ');
console.log('===============================================================\n');

function redactHost(hostname) {
  if (!hostname) return 'unknown';
  if (hostname.includes('.supabase.co') || hostname.includes('.pooler.supabase.com')) {
    const parts = hostname.split('.');
    return `${parts[0]}.${parts[1].slice(0, 4)}***.${parts.slice(2).join('.')}`;
  }
  return hostname;
}

function redactProjectRef(ref) {
  if (!ref || ref.length < 8) return '****';
  return `${ref.slice(0, 4)}...${ref.slice(-4)}`;
}

async function promptUser(question) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

async function main() {
  console.log(`[TARGET CONFIGURATION]`);
  console.log(`Target Environment:  ${target.toUpperCase()}`);
  console.log(`Execution Mode:      ${isApply ? 'LIVE APPLY (--apply active)' : 'DRY RUN (default - no changes will be made)'}`);

  // Resolve Database Connection String
  let rawDbUrl = customConnString;
  if (!rawDbUrl) {
    if (target === 'production') {
      rawDbUrl = process.env.DATABASE_URL;
    } else if (target === 'staging') {
      rawDbUrl = process.env.STAGING_DATABASE_URL || process.env.DATABASE_URL;
    }
  }

  if (!rawDbUrl && !isScratchMode) {
    console.error(`\n[FATAL] No database URL found for target "${target}". Set DATABASE_URL or STAGING_DATABASE_URL.`);
    process.exit(1);
  }

  // Parse connection details
  let dbUrlObj = null;
  let targetHost = 'localhost';
  let targetPort = '5432';
  let expectedProjectRef = 'scratch_local';

  if (rawDbUrl) {
    try {
      dbUrlObj = new URL(rawDbUrl);
      targetHost = dbUrlObj.hostname;
      targetPort = dbUrlObj.port || '5432';

      // If pooler URL on 6543, switch to port 5432 for session mode
      if (dbUrlObj.port === '6543') {
        dbUrlObj.port = '5432';
        rawDbUrl = dbUrlObj.toString();
      }

      if (dbUrlObj.username && dbUrlObj.username.includes('.')) {
        expectedProjectRef = dbUrlObj.username.split('.')[1];
      } else if (dbUrlObj.hostname.startsWith('db.')) {
        expectedProjectRef = dbUrlObj.hostname.split('.')[1];
      }
    } catch (e) {
      console.error(`\n[FATAL] Invalid database URL format: ${e.message}`);
      process.exit(1);
    }
  }

  console.log(`Target Database Host: ${redactHost(targetHost)} (Port: ${targetPort})`);
  console.log(`Project Reference:    ${redactProjectRef(expectedProjectRef)}`);
  console.log('---------------------------------------------------------------\n');

  // Confirmation Step for Live Apply
  if (isApply) {
    if (target === 'production' && !isScratchMode) {
      console.log('⚠️  WARNING: You are about to apply migrations to PRODUCTION!');
    }

    let inputRef = cliProjectRef;
    if (!inputRef) {
      inputRef = await promptUser(`Type the target project ref (${expectedProjectRef}) to confirm apply: `);
    }

    if (inputRef !== expectedProjectRef) {
      console.error(`\n[ABORTED] Project reference mismatch! (Expected "${expectedProjectRef}", got "${inputRef}"). No changes applied.`);
      process.exit(1);
    }
    console.log(`✅ Project reference confirmed: "${expectedProjectRef}". Proceeding...\n`);
  } else {
    console.log('ℹ️  DRY RUN: Validation passed. To apply migrations, pass --apply.\n');
  }

  // Backup Step (pg_dump)
  const backupDir = path.resolve(__dirname, '../backups');
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = path.join(backupDir, `backup_${target}_${timestamp}.sql`);

  console.log(`[STEP 1: PRE-MIGRATION BACKUP]`);
  if (!isScratchMode && rawDbUrl) {
    try {
      console.log(`Attempting schema-only backup via pg_dump to ${path.basename(backupFile)}...`);
      // Note: Mask password from CLI
      const safeConnString = rawDbUrl.replace(/:\/\/[^:]+:[^@]+@/, '://user:pass@');
      execSync(`pg_dump "${rawDbUrl}" --schema-only -f "${backupFile}"`, { stdio: 'pipe' });
      console.log(`✅ Pre-migration backup successfully written to ${backupFile}`);
    } catch (err) {
      const sanitizedErr = err.message.replace(/:(\/\/[^:]+:)[^@]+@/, ':$1****@');
      console.error(`\n❌ [ERROR] Pre-migration pg_dump failed: ${sanitizedErr}`);
      console.error('Explanation of common pg_dump errors:');
      console.error('  1. Command Not Found: "pg_dump" is not installed or not in PATH.');
      console.error('  2. Version Mismatch: Local pg_dump major version must match target PostgreSQL (17.x).');
      console.error('  3. Network/Port: Ensure direct session connection to port 5432 (not transaction pooler port 6543).');
      
      if (isApply && target === 'production') {
        console.error('\n[FATAL] Aborting apply because pre-migration backup failed.');
        process.exit(1);
      } else {
        console.warn('⚠️  Continuing in dry-run / non-production mode without backup.');
      }
    }
  } else {
    console.log('ℹ️  Scratch / mock environment: skipping external pg_dump step.');
  }

  // Define Planned Migrations and Rollbacks
  const migDir = path.resolve(__dirname, '../src/db/migrations');
  const plannedMigrations = [
    {
      file: '005_call_transcripts_and_extraction.sql',
      rollback: '005_rollback_call_transcripts.sql',
      description: 'Call transcript turns and post-call extraction jobs',
    },
    {
      file: '006_issue_history_and_memory_hygiene.sql',
      rollback: '006_rollback_issue_history.sql',
      description: 'Issue history tombstone and constraint links',
    },
    {
      file: '007_remove_synthetic_alex_rls_backdoor.sql',
      rollback: '007_rollback_remove_synthetic_alex_rls_backdoor.sql',
      description: 'Drop synthetic alex backdoor policies and enforce owner isolation',
    },
    {
      file: '008_structured_user_commitments.sql',
      rollback: '008_rollback_structured_user_commitments.sql',
      description: 'Structured user commitments table and backfill',
    },
    {
      file: '009_relax_profile_constraints.sql',
      rollback: '009_rollback_relax_profile_constraints.sql',
      description: 'Relax profiles.name not-null and height_cm default',
    },
    {
      file: '010_enable_rls_all_public_tables.sql',
      rollback: '010_rollback_enable_rls_all_public_tables.sql',
      description: 'Enable RLS and strict owner/catalog policies on all remaining public tables',
    },
    {
      file: '011_daily_sync_v2_and_period_summaries.sql',
      rollback: 'rollbacks/011_rollback_daily_sync_v2_and_period_summaries.sql',
      description: 'Profile onboarding attributes, daily snapshot extensions, and health period summaries',
    },
  ];

  console.log(`\n[STEP 2: PLANNED MIGRATIONS INVENTORY]`);
  plannedMigrations.forEach((m, idx) => {
    const fullPath = path.join(migDir, m.file);
    const exists = fs.existsSync(fullPath);
    console.log(`  ${idx + 1}. [${exists ? 'READY' : 'MISSING'}] ${m.file} (${m.description})`);
  });

  if (!isApply) {
    console.log('\n[DRY RUN COMPLETE] Zero migrations applied to database.');
    return;
  }

  // Live Apply Step (Only executed when --apply is passed)
  console.log(`\n[STEP 3: TRANSACTIONAL EXECUTION]`);
  let pool = null;

  if (isScratchMode) {
    console.log('Initializing scratch database with baseline migrations 001-004...');
    const { PGlite } = require('@electric-sql/pglite');
    const scratchDb = new PGlite();
    await scratchDb.exec(`
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE TABLE IF NOT EXISTS auth.users (id UUID PRIMARY KEY, email TEXT, raw_user_meta_data JSONB, raw_app_meta_data JSONB);
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID AS $$ SELECT '00000000-0000-0000-0000-000000000000'::uuid; $$ LANGUAGE sql;
    `);
    const baseFiles = [
      '001_health_memory_and_food_diary.sql',
      '002_daily_activity.sql',
      '003_google_auth_and_rls.sql',
      '004_coach_memory_and_daily_snapshots.sql',
    ];
    for (const bf of baseFiles) {
      await scratchDb.exec(fs.readFileSync(path.join(migDir, bf), 'utf8'));
    }
    const adaptQuery = async (sql, params) => {
      if (params && params.length > 0) {
        return await scratchDb.query(sql, params);
      }
      // For multi-statement or non-parameterized queries
      if (sql.includes(';') && sql.trim().split(';').filter(s => s.trim()).length > 1) {
        const res = await scratchDb.exec(sql);
        return Array.isArray(res) ? (res[res.length - 1] || { rows: [] }) : res;
      }
      return await scratchDb.query(sql);
    };

    pool = {
      query: adaptQuery,
      connect: async () => ({
        query: adaptQuery,
        release: () => {},
      }),
      end: async () => {},
    };
    console.log('✅ Scratch database initialized with baseline schema.');
  } else if (customConnString || rawDbUrl) {
    pool = new Pool({ connectionString: rawDbUrl, ssl: { rejectUnauthorized: false } });
  }

  // Pre-apply row count baseline
  const keyTables = ['profiles', 'meals', 'calls', 'user_issues', 'daily_health_snapshots'];
  const baselineCounts = {};

  if (pool) {
    try {
      for (const t of keyTables) {
        const countRes = await pool.query(`SELECT count(*)::int as c FROM ${t}`).catch(() => ({ rows: [{ c: 0 }] }));
        baselineCounts[t] = countRes.rows[0]?.c || 0;
      }
      console.log('Pre-apply table row count baseline:', baselineCounts);
    } catch (e) {
      console.warn('Baseline count warning:', e.message);
    }
  }

  // Apply migrations sequentially in single transactions
  for (const m of plannedMigrations) {
    console.log(`\nApplying: ${m.file}...`);
    const sqlPath = path.join(migDir, m.file);
    const sqlContent = fs.readFileSync(sqlPath, 'utf8');

    const client = await pool.connect();
    try {
      await client.query('BEGIN;');
      await client.query(sqlContent);
      await client.query('COMMIT;');
      console.log(`✅ SUCCESS: ${m.file}`);
    } catch (err) {
      await client.query('ROLLBACK;').catch(() => {});
      console.error(`\n❌ [MIGRATION FAILURE] Error in ${m.file}:`);
      console.error(`   ${err.message}`);
      console.error(`\n[RECOVERY INSTRUCTIONS]`);
      console.error(`To roll back any partial shifts, execute:`);
      console.error(`   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f "server/src/db/migrations/rollbacks/${m.rollback}"`);
      client.release();
      if (pool) await pool.end();
      process.exit(1);
    } finally {
      client.release();
    }
  }

  // Step 4: Verification Queries
  console.log(`\n[STEP 4: POST-APPLY VERIFICATION QUERIES]`);
  let allVerified = true;

  // 1. Backdoor check
  const backdoorRes = await pool.query(`
    SELECT count(*)::int as count FROM pg_policies 
    WHERE qual LIKE '%usr_synthetic_alex%' OR with_check LIKE '%usr_synthetic_alex%'
  `);
  const backdoorCount = backdoorRes.rows[0]?.count || 0;
  console.log(`  1. Backdoor policies count: ${backdoorCount} (Expected: 0) -> ${backdoorCount === 0 ? 'PASS ✅' : 'FAIL ❌'}`);
  if (backdoorCount !== 0) allVerified = false;

  // 2. Expected new tables
  const newTables = ['call_transcript_turns', 'call_extraction_jobs', 'issue_history', 'user_commitments'];
  const tableCheck = await pool.query(`
    SELECT table_name FROM information_schema.tables 
    WHERE table_schema = 'public' AND table_name = ANY($1)
  `, [newTables]);
  const foundTables = new Set(tableCheck.rows.map(r => r.table_name));
  const missingTables = newTables.filter(t => !foundTables.has(t));
  console.log(`  2. Required tables present (${foundTables.size}/4): -> ${missingTables.length === 0 ? 'PASS ✅' : 'FAIL ❌ (Missing: ' + missingTables.join(', ') + ')'}`);
  if (missingTables.length > 0) allVerified = false;

  // 3. Profiles constraint check
  const profColCheck = await pool.query(`
    SELECT column_name, is_nullable, column_default 
    FROM information_schema.columns 
    WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name IN ('name', 'height_cm')
  `);
  let nameNullable = false;
  let heightNoDefault = false;
  for (const row of profColCheck.rows) {
    if (row.column_name === 'name' && row.is_nullable === 'YES') nameNullable = true;
    if (row.column_name === 'height_cm' && row.column_default === null) heightNoDefault = true;
  }
  console.log(`  3. Profiles constraints relaxed: name nullable (${nameNullable}), height_cm default removed (${heightNoDefault}) -> ${nameNullable && heightNoDefault ? 'PASS ✅' : 'FAIL ❌'}`);
  if (!nameNullable || !heightNoDefault) allVerified = false;

  // 4. Row counts unchanged
  let rowCountsPreserved = true;
  for (const t of keyTables) {
    const postRes = await pool.query(`SELECT count(*)::int as c FROM ${t}`).catch(() => ({ rows: [{ c: 0 }] }));
    const postCount = postRes.rows[0]?.c || 0;
    if (postCount !== baselineCounts[t]) {
      console.warn(`  ⚠️ Row count discrepancy in ${t}: baseline ${baselineCounts[t]} vs post-apply ${postCount}`);
      rowCountsPreserved = false;
    }
  }
  console.log(`  4. Row counts of key tables unchanged: -> ${rowCountsPreserved ? 'PASS ✅' : 'FAIL ❌'}`);
  if (!rowCountsPreserved) allVerified = false;

  console.log('\n===============================================================');
  console.log(`OVERALL MIGRATION STATUS: ${allVerified ? 'ALL VERIFICATIONS PASSED ✅' : 'VERIFICATION FAILED ❌'}`);
  console.log('===============================================================\n');

  if (pool) await pool.end();
  if (!allVerified) process.exit(1);
}

main().catch((err) => {
  console.error('\n[FATAL ERROR]:', err);
  process.exit(1);
});
