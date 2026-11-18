const { Pool } = require('pg');
require('dotenv').config({ path: 'server/.env' });

async function dumpProductionSchema() {
  const sessionUrl = new URL(process.env.DATABASE_URL);
  sessionUrl.port = '5432';

  const pool = new Pool({ connectionString: sessionUrl.toString(), ssl: { rejectUnauthorized: false } });

  try {
    console.log('Connecting to production direct port 5432...');

    // 1. All public tables
    const tablesRes = await pool.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name;
    `);
    const prodTables = tablesRes.rows.map(r => r.table_name);
    console.log(`\n--- PRODUCTION PUBLIC TABLES (${prodTables.length}) ---`);
    console.log(prodTables.join(', '));

    // 2. All public columns
    const colsRes = await pool.query(`
      SELECT table_name, column_name, data_type, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_schema = 'public'
      ORDER BY table_name, ordinal_position;
    `);

    // 3. All RLS policies in production
    const polRes = await pool.query(`
      SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
      FROM pg_policies
      WHERE schemaname = 'public'
      ORDER BY tablename, policyname;
    `);
    console.log(`\n--- PRODUCTION RLS POLICIES (${polRes.rows.length}) ---`);

    // Backdoor policies check
    const backdoorPolicies = polRes.rows.filter(p => 
      (p.qual && p.qual.includes('usr_synthetic_alex')) || 
      (p.with_check && p.with_check.includes('usr_synthetic_alex'))
    );
    console.log(`\nBackdoor policies referencing usr_synthetic_alex: ${backdoorPolicies.length}`);
    backdoorPolicies.forEach(p => {
      console.log(`  - Table: ${p.tablename} | Policy: ${p.policyname} | Cmd: ${p.cmd}`);
    });

    // 4. Profiles table specifics
    const profCols = colsRes.rows.filter(c => c.table_name === 'profiles');
    console.log(`\n--- PROFILES TABLE COLUMNS (${profCols.length}) ---`);
    profCols.forEach(c => {
      console.log(`  ${c.column_name}: ${c.data_type} | Nullable: ${c.is_nullable} | Default: ${c.column_default}`);
    });

    // 5. Check existence of migration 005-009 tables
    const newTables = ['call_transcript_turns', 'call_extraction_jobs', 'issue_history', 'user_commitments'];
    const existingNewTables = prodTables.filter(t => newTables.includes(t));
    console.log(`\n--- MIGRATIONS 005-009 TABLES IN PRODUCTION ---`);
    console.log(`Expected new: ${newTables.join(', ')}`);
    console.log(`Currently in production: ${existingNewTables.length > 0 ? existingNewTables.join(', ') : 'NONE (Unapplied)'}`);

    // 6. Check columns added by 005-006 in existing tables
    const callsCols = colsRes.rows.filter(c => c.table_name === 'calls').map(c => c.column_name);
    console.log(`\ncalls columns: summary exists? ${callsCols.includes('summary')}, key_takeaways exists? ${callsCols.includes('key_takeaways')}`);

    // 7. Extensions and public routines
    const ext = await pool.query('SELECT extname FROM pg_extension');
    console.log(`\nExtensions: ${ext.rows.map(r => r.extname).join(', ')}`);

    const fns = await pool.query(`
      SELECT routine_name FROM information_schema.routines 
      WHERE routine_schema = 'public'
    `);
    console.log(`Public routines (${fns.rows.length}): ${fns.rows.map(r => r.routine_name).join(', ')}`);

  } catch (err) {
    console.error('Error querying production schema:', err);
  } finally {
    await pool.end();
  }
}

dumpProductionSchema();
