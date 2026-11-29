const fs = require('fs');
const path = require('path');
const { Client } = require('../node_modules/pg');
require('../node_modules/dotenv').config({ path: 'server/.env' });

const KEEP_EMAIL = 'aryandadhich18@gmail.com';

async function run() {
  const isApply = process.argv.includes('--apply');
  console.log('=====================================================');
  console.log(' HealthFreak User Accounts Deletion Script');
  console.log(` Target to KEEP: ${KEEP_EMAIL}`);
  console.log(` Mode: ${isApply ? '*** APPLY (LIVE DELETION) ***' : 'DRY RUN (READ-ONLY)'}`);
  console.log('=====================================================\n');

  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();

  // 1. Find user to keep
  const keepUserRes = await client.query('SELECT id, email FROM auth.users WHERE LOWER(email) = LOWER($1)', [KEEP_EMAIL]);
  if (keepUserRes.rows.length === 0) {
    console.error(`[Error] User to keep (${KEEP_EMAIL}) was not found in auth.users! Aborting.`);
    await client.end();
    process.exit(1);
  }
  const keepUserId = keepUserRes.rows[0].id;
  console.log(`[Safe] Keeping user: ${KEEP_EMAIL} (UUID: ${keepUserId})`);

  // 2. Find users to delete
  const deleteUsersRes = await client.query('SELECT id, email, created_at FROM auth.users WHERE id != $1', [keepUserId]);
  const usersToDelete = deleteUsersRes.rows;
  console.log(`[Target] Found ${usersToDelete.length} accounts to delete:`);
  for (const u of usersToDelete) {
    console.log(`  - ${u.email} (UUID: ${u.id})`);
  }

  const deleteUserIds = usersToDelete.map(u => u.id);

  // 3. Scan all public tables for columns referencing user_id or id
  const publicTablesRes = await client.query(`
    SELECT table_name 
    FROM information_schema.tables 
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
  `);
  const publicTables = publicTablesRes.rows.map(r => r.table_name);

  // 4. Gather backup data
  const backupData = {
    exportedAt: new Date().toISOString(),
    keptUser: { id: keepUserId, email: KEEP_EMAIL },
    deletedUsers: usersToDelete,
    tableRecords: {},
  };

  for (const table of publicTables) {
    try {
      // Check if table has user_id or id (for profiles)
      const colsRes = await client.query(`
        SELECT column_name 
        FROM information_schema.columns 
        WHERE table_schema = 'public' AND table_name = $1 AND column_name IN ('user_id', 'id')
      `, [table]);
      const cols = colsRes.rows.map(r => r.column_name);

      if (cols.includes('user_id')) {
        const rowsRes = await client.query(`
          SELECT * FROM "${table}" WHERE user_id::text != $1
        `, [keepUserId]);
        if (rowsRes.rows.length > 0) {
          backupData.tableRecords[table] = rowsRes.rows;
          console.log(`  - Table "${table}" (user_id): ${rowsRes.rows.length} rows to delete`);
        }
      } else if (table === 'profiles' && cols.includes('id')) {
        const rowsRes = await client.query(`
          SELECT * FROM public.profiles WHERE id::text != $1
        `, [keepUserId]);
        if (rowsRes.rows.length > 0) {
          backupData.tableRecords['profiles'] = rowsRes.rows;
          console.log(`  - Table "profiles" (id): ${rowsRes.rows.length} rows to delete`);
        }
      }
    } catch (err) {
      console.warn(`  - Error reading table "${table}":`, err.message);
    }
  }

  // 5. Save JSON backup
  const backupDir = path.resolve(__dirname, '../backups');
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = path.join(backupDir, `purge_users_backup_${timestamp}.json`);
  fs.writeFileSync(backupFile, JSON.stringify(backupData, null, 2), 'utf8');
  console.log(`\n[Backup] Full pre-deletion backup exported to:\n  ${backupFile}\n`);

  if (!isApply) {
    console.log('[Notice] Dry-run complete. NO DATA WAS MODIFIED.');
    console.log('[Notice] Run with --apply to execute permanent deletion.');
    await client.end();
    return;
  }

  // 6. Execute atomic deletion
  console.log('[Execute] Starting atomic deletion transaction...');
  try {
    await client.query('BEGIN');

    // Delete from public tables first
    for (const table of Object.keys(backupData.tableRecords)) {
      if (table === 'profiles') continue; // Delete profiles after dependents
      try {
        const delRes = await client.query(`
          DELETE FROM "${table}" WHERE user_id::text != $1
        `, [keepUserId]);
        console.log(`  [Deleted] "${table}": ${delRes.rowCount} rows`);
      } catch (err) {
        console.warn(`  [Warning] "${table}" delete:`, err.message);
      }
    }

    // Delete other profiles
    const delProfiles = await client.query(`
      DELETE FROM public.profiles WHERE id::text != $1
    `, [keepUserId]);
    console.log(`  [Deleted] "public.profiles": ${delProfiles.rowCount} profiles`);

    // Delete other auth users from auth.users (cascades auth.identities, auth.sessions)
    const delAuthUsers = await client.query(`
      DELETE FROM auth.users WHERE id != $1
    `, [keepUserId]);
    console.log(`  [Deleted] "auth.users": ${delAuthUsers.rowCount} accounts`);

    await client.query('COMMIT');
    console.log('\n[Success] All accounts other than aryandadhich18@gmail.com permanently deleted!');

    // Post-check
    const remainingAuth = await client.query('SELECT id, email FROM auth.users');
    console.log(`\nRemaining users in auth.users (${remainingAuth.rows.length}):`);
    for (const r of remainingAuth.rows) {
      console.log(`  - ${r.email} (${r.id})`);
    }

    const remainingProfiles = await client.query('SELECT id, name FROM public.profiles');
    console.log(`Remaining profiles in public.profiles (${remainingProfiles.rows.length}):`);
    for (const r of remainingProfiles.rows) {
      console.log(`  - ${r.name} (${r.id})`);
    }

  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[Error] Transaction failed and was rolled back:', err);
  } finally {
    await client.end();
  }
}

run().catch(console.error);
