const fs = require('fs');
const path = require('path');
const { Client } = require('../node_modules/pg');
require('../node_modules/dotenv').config({ path: 'server/.env' });

async function run() {
  const isApply = process.argv.includes('--apply');
  console.log('=====================================================');
  console.log(' HealthFreak Demo & Unlinked Profiles Purge');
  console.log(` Mode: ${isApply ? '*** APPLY (LIVE DATABASE REMOVAL) ***' : 'DRY RUN (READ-ONLY)'}`);
  console.log('=====================================================\n');

  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();

  // 1. Identify unlinked profiles
  const unlinkedProfilesRes = await client.query(`
    SELECT id, name, created_at 
    FROM public.profiles 
    WHERE id NOT IN (SELECT id::text FROM auth.users)
  `);
  const unlinkedProfiles = unlinkedProfilesRes.rows;
  console.log(`Found ${unlinkedProfiles.length} unlinked demo/test profiles to purge.`);

  if (unlinkedProfiles.length === 0) {
    console.log('No demo profiles found to delete. Database is already clean.');
    await client.end();
    return;
  }

  // 2. Identify dependent rows
  const dependentTables = [
    'meals',
    'meal_items',
    'calls',
    'daily_health_snapshots',
    'health_conditions',
    'profile_facts',
    'user_consents',
    'user_issues',
  ];

  const backupData = {
    purgedAt: new Date().toISOString(),
    profiles: unlinkedProfiles,
    dependents: {},
  };

  for (const table of dependentTables) {
    try {
      const depRes = await client.query(`
        SELECT * FROM "${table}" 
        WHERE user_id NOT IN (SELECT id::text FROM auth.users)
      `);
      backupData.dependents[table] = depRes.rows;
      console.log(`  - ${table}: ${depRes.rows.length} rows to purge`);
    } catch (err) {
      console.warn(`  - ${table}: skipped (${err.message})`);
    }
  }

  // 3. Export backup JSON
  const backupDir = path.resolve(__dirname, '../backups');
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = path.join(backupDir, `demo_profiles_backup_${timestamp}.json`);
  fs.writeFileSync(backupFile, JSON.stringify(backupData, null, 2), 'utf8');
  console.log(`\n[Backup] Pre-purge backup safely exported to:\n  ${backupFile}\n`);

  if (!isApply) {
    console.log('[Notice] Dry-run complete. NO ROWS MODIFIED OR DELETED.');
    console.log('[Notice] To permanently remove, re-run with --apply.');
    await client.end();
    return;
  }

  // 4. Atomic deletion in a transaction
  console.log('[Purge] Executing deletion in an atomic transaction...');
  try {
    await client.query('BEGIN');

    for (const table of dependentTables) {
      try {
        const delRes = await client.query(`
          DELETE FROM "${table}" 
          WHERE user_id NOT IN (SELECT id::text FROM auth.users)
        `);
        console.log(`  [Deleted] ${table}: ${delRes.rowCount} rows`);
      } catch (err) {
        console.warn(`  [Notice] ${table}: ${err.message}`);
      }
    }

    const delProfilesRes = await client.query(`
      DELETE FROM public.profiles 
      WHERE id NOT IN (SELECT id::text FROM auth.users)
    `);
    console.log(`  [Deleted] public.profiles: ${delProfilesRes.rowCount} demo profiles`);

    await client.query('COMMIT');
    console.log('\n[Success] All demo profiles and orphaned records successfully purged!');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[Error] Transaction rolled back due to error:', err);
  } finally {
    await client.end();
  }
}

run().catch(console.error);
