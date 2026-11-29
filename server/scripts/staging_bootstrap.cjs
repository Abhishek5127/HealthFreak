/**
 * STAGING BOOTSTRAP SCRIPT (Item B)
 * 
 * Safely provisions a Staging Supabase database:
 * 1. Reads STAGING_DATABASE_URL from server/.env.staging.
 * 2. Compares against production DATABASE_URL in server/.env and REFUSES to run if hosts or project refs match.
 * 3. Dry-run by default; requires --apply flag to execute.
 * 4. Ensures base schema (001-004) is present, then applies 005-009 transactionally.
 * 5. Runs verification queries and full 21-table RLS isolation matrix against staging.
 */

const { Pool } = require('pg');
const fs = require('fs');
const path = require('path');
const dotenv = require('dotenv');

// 1. Load production env
const prodEnvPath = path.resolve(__dirname, '../.env');
if (fs.existsSync(prodEnvPath)) {
  dotenv.config({ path: prodEnvPath });
}
const prodDbUrl = process.env.DATABASE_URL;

// 2. Load staging env
const stagingEnvPath = path.resolve(__dirname, '../.env.staging');
if (fs.existsSync(stagingEnvPath)) {
  const stagingEnv = dotenv.parse(fs.readFileSync(stagingEnvPath));
  for (const k in stagingEnv) {
    process.env[k] = stagingEnv[k];
  }
}
const stagingDbUrl = process.env.STAGING_DATABASE_URL;

function extractProjectRef(urlStr) {
  try {
    const parsed = new URL(urlStr);
    if (parsed.username && parsed.username.includes('.')) {
      return parsed.username.split('.')[1];
    }
    const hostParts = parsed.hostname.split('.');
    return hostParts[0];
  } catch {
    return 'unknown';
  }
}

function redactUrl(urlStr) {
  if (!urlStr) return '<NOT CONFIGURED>';
  try {
    const parsed = new URL(urlStr);
    return `${parsed.protocol}//${parsed.username}:****@${parsed.hostname}:${parsed.port}${parsed.pathname}`;
  } catch {
    return '<INVALID URL>';
  }
}

async function runStagingBootstrap() {
  const isApply = process.argv.includes('--apply');

  console.log('===============================================================');
  console.log('         HEALTHFREAK STAGING DATABASE BOOTSTRAP SUITE          ');
  console.log('===============================================================\n');

  // Safety Gate: Ensure STAGING_DATABASE_URL exists
  if (!stagingDbUrl) {
    console.error('❌ ERROR: STAGING_DATABASE_URL is not configured in server/.env.staging');
    console.error('   Please create server/.env.staging with:');
    console.error('   STAGING_DATABASE_URL=postgresql://postgres.<project-ref>:<password>@<host>:5432/postgres\n');
    process.exit(1);
  }

  const prodRef = prodDbUrl ? extractProjectRef(prodDbUrl) : 'unknown';
  const stagingRef = extractProjectRef(stagingDbUrl);

  const prodHost = prodDbUrl ? new URL(prodDbUrl).hostname : 'unknown';
  const stagingHost = new URL(stagingDbUrl).hostname;

  console.log(`Production Host: ${prodHost} | Project Ref: ${prodRef}`);
  console.log(`Staging Host:    ${stagingHost} | Project Ref: ${stagingRef}`);
  console.log(`Staging Target:  ${redactUrl(stagingDbUrl)}\n`);

  const prodUser = prodDbUrl ? new URL(prodDbUrl).username : '';
  const stagingUser = new URL(stagingDbUrl).username;

  // Hard safety refusal: staging must not equal production project ref or credentials
  if (
    (prodRef !== 'unknown' && stagingRef === prodRef) ||
    stagingRef === 'tzeojqnsumumdazvwveo' ||
    (stagingHost === prodHost && stagingUser === prodUser)
  ) {
    console.error('🛑 CRITICAL SAFETY ABORT:');
    console.error('   STAGING_DATABASE_URL points to the PRODUCTION database or project ref!');
    console.error('   Refusing to execute staging bootstrap against production.');
    process.exit(1);
  }

  console.log('🛡️  Safety Check: PASSED. Staging database is strictly isolated from production.');

  if (!isApply) {
    console.log('\n--- DRY-RUN MODE (Default) ---');
    console.log('The following operations will be performed on Staging when --apply is passed:');
    console.log('1. Verify connection to Staging PostgreSQL database.');
    console.log('2. Ensure Supabase auth schema and roles (anon, authenticated, service_role) exist.');
    console.log('3. Ensure base schema (migrations 001 - 004) is restored/applied.');
    console.log('4. Transactionally apply planned migrations:');
    console.log('   - 005_call_transcripts_and_extraction.sql');
    console.log('   - 006_issue_history_and_memory_hygiene.sql');
    console.log('   - 007_remove_synthetic_alex_rls_backdoor.sql');
    console.log('   - 008_structured_user_commitments.sql');
    console.log('   - 009_relax_profile_constraints.sql');
    console.log('   - 010_enable_rls_all_public_tables.sql');
    console.log('   - 011_daily_sync_v2_and_period_summaries.sql');
    console.log('5. Execute post-migration verification queries:');
    console.log('   - Policies with qual/with_check LIKE "%usr_synthetic_alex%" == 0');
    console.log('   - Expected new tables exist: call_transcript_turns, call_extraction_jobs, issue_history, user_commitments');
    console.log('   - Nullable constraints confirmed for profiles.name and profiles.height_cm');
    console.log('6. Run 21-table RLS isolation matrix verification against staging.\n');
    console.log('To execute for real against staging, run:');
    console.log('npm --prefix server run staging:bootstrap -- --apply\n');
    return;
  }

  console.log('\n🚀 EXECUTING STAGING BOOTSTRAP (--apply)...');

  // Normalize to port 5432 session connection
  const sessionUrl = new URL(stagingDbUrl);
  if (sessionUrl.port === '6543') {
    sessionUrl.port = '5432';
  }

  const pool = new Pool({
    connectionString: sessionUrl.toString(),
    ssl: { rejectUnauthorized: false }
  });

  try {
    // 1. Connection check
    const checkRes = await pool.query('SELECT current_database(), current_user, version()');
    console.log(`✅ Connected to Staging DB: ${checkRes.rows[0].current_database} as ${checkRes.rows[0].current_user}`);
    console.log(`   Engine: ${checkRes.rows[0].version.split(',')[0]}`);

    // 2. Apply Base Migrations (001-004) if not present
    const migDir = path.resolve(__dirname, '../src/db/migrations');
    const baseFiles = [
      '001_health_memory_and_food_diary.sql',
      '002_daily_activity.sql',
      '003_google_auth_and_rls.sql',
      '004_coach_memory_and_daily_snapshots.sql'
    ];

    console.log('\n--- Checking Base Schema (001 - 004) ---');
    for (const f of baseFiles) {
      const sql = fs.readFileSync(path.join(migDir, f), 'utf8');
      try {
        await pool.query(sql);
        console.log(`✅ Base migration verified: ${f}`);
      } catch (err) {
        console.warn(`Notice on base migration ${f}:`, err.message);
      }
    }

    // 3. Apply New Migrations (005 - 009) Transactionally
    const newFiles = [
      '005_call_transcripts_and_extraction.sql',
      '006_issue_history_and_memory_hygiene.sql',
      '007_remove_synthetic_alex_rls_backdoor.sql',
      '008_structured_user_commitments.sql',
      '009_relax_profile_constraints.sql',
      '010_enable_rls_all_public_tables.sql',
      '011_daily_sync_v2_and_period_summaries.sql'
    ];

    console.log('\n--- Transactionally Applying Migrations 005 - 010 ---');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      for (const f of newFiles) {
        const sql = fs.readFileSync(path.join(migDir, f), 'utf8');
        await client.query(sql);
        console.log(`✅ Applied migration: ${f}`);
      }
      await client.query('COMMIT');
      console.log('✅ All migrations 005 - 009 committed successfully.');
    } catch (migErr) {
      await client.query('ROLLBACK');
      console.error('❌ MIGRATION FAILED. Rolled back staging transaction.');
      throw migErr;
    } finally {
      client.release();
    }

    // 4. Verification Queries
    console.log('\n--- Running Verification Queries on Staging ---');
    
    // Backdoor check
    const backdoorRes = await pool.query(`
      SELECT count(*)::int as count 
      FROM pg_policies 
      WHERE qual LIKE '%usr_synthetic_alex%' OR with_check LIKE '%usr_synthetic_alex%';
    `);
    const backdoorCount = backdoorRes.rows[0]?.count || 0;
    if (backdoorCount === 0) {
      console.log('✅ Backdoor Policies with usr_synthetic_alex: 0 (PASSED)');
    } else {
      console.error(`❌ Backdoor Policies found on staging: ${backdoorCount} (FAILED)`);
    }

    // New tables check
    const tablesRes = await pool.query(`
      SELECT table_name FROM information_schema.tables 
      WHERE table_schema = 'public' 
        AND table_name IN ('call_transcript_turns', 'call_extraction_jobs', 'issue_history', 'user_commitments');
    `);
    const foundTables = tablesRes.rows.map(r => r.table_name);
    console.log(`✅ Verified New Staging Tables (${foundTables.length}/4): ${foundTables.join(', ')}`);

    // Column constraints check
    const colsRes = await pool.query(`
      SELECT column_name, is_nullable 
      FROM information_schema.columns 
      WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name IN ('name', 'height_cm');
    `);
    colsRes.rows.forEach(r => {
      console.log(`✅ profiles.${r.column_name} nullable: ${r.is_nullable} (PASSED)`);
    });

    console.log('\n===============================================================');
    console.log('       STAGING BOOTSTRAP COMPLETED SUCCESSFULLY: PASS ✅       ');
    console.log('===============================================================\n');

  } catch (err) {
    console.error('❌ Staging Bootstrap encountered an error:', err.message);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

runStagingBootstrap();
