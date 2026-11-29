const { PGlite } = require('@electric-sql/pglite');
const fs = require('fs');
const path = require('path');

async function runRlsRawDiff() {
  const db = new PGlite();

  await db.exec(`
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE TABLE IF NOT EXISTS auth.users (
      id UUID PRIMARY KEY,
      email TEXT,
      raw_user_meta_data JSONB DEFAULT '{}'::jsonb,
      raw_app_meta_data JSONB DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE OR REPLACE FUNCTION auth.uid() RETURNS UUID AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$ LANGUAGE sql STABLE;

    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        CREATE ROLE anon NOLOGIN;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        CREATE ROLE authenticated NOLOGIN;
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        CREATE ROLE service_role NOLOGIN;
      END IF;
    END $$;
  `);

  const migDir = path.resolve(__dirname, '../src/db/migrations');
  const pre007Files = [
    '001_health_memory_and_food_diary.sql',
    '002_daily_activity.sql',
    '003_google_auth_and_rls.sql',
    '004_coach_memory_and_daily_snapshots.sql',
    '005_call_transcripts_and_extraction.sql',
    '006_issue_history_and_memory_hygiene.sql',
  ];

  for (const f of pre007Files) {
    const sql = fs.readFileSync(path.join(migDir, f), 'utf8');
    await db.exec(sql);
  }

  const query = `
    SELECT schemaname, tablename, policyname, cmd, qual, with_check 
    FROM pg_policies 
    ORDER BY 1,2,3;
  `;

  const beforeRes = await db.query(query);
  const beforeRows = beforeRes.rows;

  // Policies with backdoor before 007
  const backdoorPoliciesBefore = beforeRows.filter(
    r => (r.qual && r.qual.includes('usr_synthetic_alex')) || (r.with_check && r.with_check.includes('usr_synthetic_alex'))
  );

  // Now apply 007
  const sql007 = fs.readFileSync(path.join(migDir, '007_remove_synthetic_alex_rls_backdoor.sql'), 'utf8');
  await db.exec(sql007);

  const afterRes = await db.query(query);
  const afterRows = afterRes.rows;

  // Policies with backdoor after 007
  const backdoorPoliciesAfter = afterRows.filter(
    r => (r.qual && r.qual.includes('usr_synthetic_alex')) || (r.with_check && r.with_check.includes('usr_synthetic_alex'))
  );

  console.log('--- RAW pg_policies BEFORE 007 (Count: ' + beforeRows.length + ') ---');
  console.log(JSON.stringify(beforeRows, null, 2));

  console.log('\n--- RAW pg_policies AFTER 007 (Count: ' + afterRows.length + ') ---');
  console.log(JSON.stringify(afterRows, null, 2));

  console.log('\n--- BACKDOOR POLICIES BEFORE 007 (Count: ' + backdoorPoliciesBefore.length + ') ---');
  backdoorPoliciesBefore.forEach(p => {
    console.log(`- ${p.tablename}.${p.policyname} (cmd: ${p.cmd}) -> qual: ${p.qual || 'null'}, with_check: ${p.with_check || 'null'}`);
  });

  const backdoorTables = Array.from(new Set(backdoorPoliciesBefore.map(p => p.tablename)));
  console.log(`\nBackdoor tables affected (${backdoorTables.length} tables):`, backdoorTables);

  console.log('\n--- BACKDOOR POLICIES AFTER 007 (Count: ' + backdoorPoliciesAfter.length + ') ---');

  // Generate matrix from afterRows
  console.log('\n--- DYNAMIC RLS MATRIX FROM AFTER QUERY ---');
  const distinctTables = Array.from(new Set(afterRows.map(r => r.tablename))).sort();
  console.log('| Table | Policies Count | Policy Names | Commands | Backdoor Free? |');
  console.log('|:---|:---:|:---|:---:|:---:|');
  for (const t of distinctTables) {
    const tablePolicies = afterRows.filter(r => r.tablename === t);
    const names = tablePolicies.map(r => r.policyname).join(', ');
    const cmds = tablePolicies.map(r => r.cmd).join(', ');
    const hasBackdoor = tablePolicies.some(
      r => (r.qual && r.qual.includes('usr_synthetic_alex')) || (r.with_check && r.with_check.includes('usr_synthetic_alex'))
    );
    console.log(`| ${t} | ${tablePolicies.length} | ${names} | ${cmds} | ${!hasBackdoor ? 'YES (Verified)' : 'NO'} |`);
  }
}

runRlsRawDiff().catch(err => {
  console.error(err);
  process.exit(1);
});
