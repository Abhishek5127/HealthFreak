const { Client } = require('pg');
require('dotenv').config({ path: 'server/.env' });
require('dotenv').config({ path: '.env' });

async function runSecurityAudit() {
  const dbUrl = process.env.DATABASE_URL;
  const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
  const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;

  if (!dbUrl || !supabaseUrl || !anonKey) {
    console.error('Missing required env vars (DATABASE_URL, SUPABASE_URL, SUPABASE_ANON_KEY)');
    process.exit(1);
  }

  let directUrl = dbUrl;
  if (directUrl.includes(':6543')) {
    directUrl = directUrl.replace(':6543', ':5432');
  }

  const client = new Client({
    connectionString: directUrl,
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 10000,
  });

  await client.connect();

  console.log('===============================================================');
  console.log('       PRODUCTION SECURITY AUDIT: DIRECT & READ-ONLY           ');
  console.log('===============================================================\n');

  // 1. Table schema reconciliation
  const schemaSummary = await client.query(`
    SELECT table_schema, count(*)::int as table_count
    FROM information_schema.tables 
    WHERE table_type = 'BASE TABLE'
    GROUP BY table_schema 
    ORDER BY 2 DESC;
  `);
  console.log('--- SCHEMA RECONCILIATION ---');
  console.table(schemaSummary.rows);

  // 2. Production Public Tables Catalog Audit
  const catalogQuery = `
    SELECT 
      c.relname AS tablename,
      c.relrowsecurity AS rls_enabled,
      c.relforcerowsecurity AS rls_forced,
      COALESCE(p.pol_count, 0)::int AS policy_count,
      has_table_privilege('anon', c.oid, 'SELECT') AS anon_select,
      has_table_privilege('anon', c.oid, 'INSERT') AS anon_insert,
      has_table_privilege('anon', c.oid, 'UPDATE') AS anon_update,
      has_table_privilege('anon', c.oid, 'DELETE') AS anon_delete,
      has_table_privilege('authenticated', c.oid, 'SELECT') AS auth_select,
      has_table_privilege('authenticated', c.oid, 'INSERT') AS auth_insert,
      has_table_privilege('authenticated', c.oid, 'UPDATE') AS auth_update,
      has_table_privilege('authenticated', c.oid, 'DELETE') AS auth_delete
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    LEFT JOIN (
      SELECT tablename, count(*) AS pol_count
      FROM pg_policies
      WHERE schemaname = 'public'
      GROUP BY tablename
    ) p ON p.tablename = c.relname
    WHERE n.nspname = 'public' AND c.relkind = 'r'
    ORDER BY c.relname;
  `;
  const catalogRes = await client.query(catalogQuery);
  const tables = catalogRes.rows;

  console.log('\n--- PUBLIC TABLES CATALOG AUDIT (Count: ' + tables.length + ') ---');
  console.table(tables);

  // Flag RLS off or grants without policy
  const rlsOff = tables.filter(t => !t.rls_enabled);
  const rlsOnZeroPol = tables.filter(t => t.rls_enabled && t.policy_count === 0);
  console.log(`\nFlagged Tables with RLS OFF (${rlsOff.length} tables):`, rlsOff.map(t => t.tablename));
  console.log(`Flagged Tables with RLS ON but 0 policies (${rlsOnZeroPol.length} tables):`, rlsOnZeroPol.map(t => t.tablename));

  // 3. Inspect columns of RLS-off tables to determine owner column (id vs user_id vs backend-only)
  const columnsRes = await client.query(`
    SELECT table_name, column_name, data_type 
    FROM information_schema.columns 
    WHERE table_schema = 'public' 
    ORDER BY table_name, ordinal_position;
  `);
  const columnsByTable = {};
  for (const col of columnsRes.rows) {
    if (!columnsByTable[col.table_name]) columnsByTable[col.table_name] = [];
    columnsByTable[col.table_name].push(col.column_name);
  }

  // 4. Production pg_policies Dump
  const prodPoliciesRes = await client.query(`
    SELECT schemaname, tablename, policyname, cmd, qual, with_check 
    FROM pg_policies 
    WHERE schemaname = 'public'
    ORDER BY 1,2,3;
  `);
  console.log('\n--- PRODUCTION pg_policies (Count: ' + prodPoliciesRes.rows.length + ') ---');
  console.table(prodPoliciesRes.rows);

  // Check if app_messages exists in production and its policy
  const appMessagesPol = prodPoliciesRes.rows.filter(p => p.tablename === 'app_messages');
  console.log('\napp_messages policy in production:', appMessagesPol);

  // Check policies containing usr_synthetic_alex in production
  const backdoorInProd = prodPoliciesRes.rows.filter(
    p => (p.qual && p.qual.includes('usr_synthetic_alex')) || (p.with_check && p.with_check.includes('usr_synthetic_alex'))
  );
  console.log(`\nPolicies mentioning usr_synthetic_alex in production (${backdoorInProd.length} policies):`);
  console.table(backdoorInProd);

  // 5. Storage Buckets Audit
  const storageBucketsRes = await client.query(`
    SELECT b.id, b.name, b.public, b.created_at, count(o.id)::int as object_count
    FROM storage.buckets b
    LEFT JOIN storage.objects o ON o.bucket_id = b.id
    GROUP BY b.id, b.name, b.public, b.created_at
    ORDER BY b.name;
  `);
  console.log('\n--- STORAGE BUCKETS AUDIT ---');
  console.table(storageBucketsRes.rows);

  await client.end();

  // 6. PostgREST Anon-Key Exposure Test across all public tables
  console.log('\n===============================================================');
  console.log('       ANON-KEY POSTGREST EXPOSURE TEST (READ-ONLY)            ');
  console.log('===============================================================\n');

  const exposureResults = [];
  const cleanBaseUrl = supabaseUrl.replace(/\/$/, '');

  for (const t of tables) {
    const endpoint = `${cleanBaseUrl}/rest/v1/${t.tablename}?select=*&limit=1`;
    try {
      const response = await fetch(endpoint, {
        method: 'GET',
        headers: {
          'apikey': anonKey,
          'Authorization': `Bearer ${anonKey}`,
        },
      });

      const status = response.status;
      let bodyState = 'UNKNOWN';
      let rowCount = 0;

      if (response.ok) {
        const data = await response.json();
        if (Array.isArray(data)) {
          rowCount = data.length;
          bodyState = data.length === 0 ? 'EMPTY_ARRAY_[]' : `NON_EMPTY_[${data.length}_ROW]`;
        } else {
          bodyState = 'NON_ARRAY_OBJECT';
        }
      } else {
        const text = await response.text();
        bodyState = `ERROR_${status}`;
      }

      exposureResults.push({
        table: t.tablename,
        rls_enabled: t.rls_enabled,
        policy_count: t.policy_count,
        http_status: status,
        result_state: bodyState,
        data_exposed: bodyState.startsWith('NON_EMPTY'),
      });
    } catch (err) {
      exposureResults.push({
        table: t.tablename,
        rls_enabled: t.rls_enabled,
        policy_count: t.policy_count,
        http_status: 'FETCH_ERROR',
        result_state: err.message,
        data_exposed: false,
      });
    }
  }

  console.table(exposureResults);

  const exposedTables = exposureResults.filter(r => r.data_exposed);
  console.log(`\nCRITICAL: Tables with DATA EXPOSED via Anon Key (${exposedTables.length} tables):`, exposedTables.map(r => r.table));

  // Print columns for all RLS OFF or exposed tables
  console.log('\n--- COLUMNS FOR RLS-OFF / EXPOSED TABLES ---');
  for (const t of rlsOff) {
    console.log(`Table: ${t.tablename} -> Columns: [${(columnsByTable[t.tablename] || []).join(', ')}]`);
  }
}

runSecurityAudit().catch(err => {
  console.error('Fatal audit error:', err);
  process.exit(1);
});
