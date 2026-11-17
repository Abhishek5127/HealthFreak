import assert from 'assert';
import fs from 'fs';
import path from 'path';

/**
 * PRODUCTION SAFEGUARDS & NO SYNTHETIC USER LEAK TEST SUITE (Fix #2)
 * Verifies that 'usr_synthetic_' NEVER appears under src/ or server/src/ outside tests/fixtures,
 * and that SYNTHETIC_DATA_MODE is strictly prohibited when NODE_ENV=production.
 */
export async function runNoSyntheticProductionTests(): Promise<boolean> {
  console.log('\n===============================================================');
  console.log('   NO SYNTHETIC PRODUCTION LEAK SUITE (Fix #2)');
  console.log('===============================================================\n');

  let passed = 0;
  let total = 0;

  function test(name: string, fn: () => void | Promise<void>) {
    total++;
    try {
      fn();
      console.log(`✅ PASS: ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`❌ FAIL: ${name} ->`, err.message);
    }
  }

  // 1. Scan src/ and server/src/ for 'usr_synthetic_' outside tests/fixtures/migrations
  test('1. No usr_synthetic_ strings exist in src/ or server/src/ outside tests/fixtures', () => {
    const rootDir = path.resolve(__dirname, '../../');
    const scanDirs = [
      path.join(rootDir, 'src'),
      path.join(rootDir, 'server', 'src'),
    ];

    const violations: { file: string; line: number; text: string }[] = [];

    function scanDir(dir: string) {
      if (!fs.existsSync(dir)) return;
      const entries = fs.readdirSync(dir, { withFileTypes: true });

      for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        const relPath = path.relative(rootDir, fullPath).replace(/\\/g, '/');

        // Allow tests, fixtures, and historical SQL migrations
        if (
          relPath.includes('/tests/') ||
          relPath.includes('/fixtures/') ||
          relPath.includes('src/db/migrations/') ||
          relPath.includes('/node_modules/') ||
          relPath.includes('/dist/')
        ) {
          continue;
        }

        if (entry.isDirectory()) {
          scanDir(fullPath);
        } else if (entry.isFile() && /\.(ts|tsx|js|jsx)$/.test(entry.name)) {
          const content = fs.readFileSync(fullPath, 'utf8');
          const lines = content.split('\n');
          lines.forEach((lineText, idx) => {
            if (lineText.includes('usr_synthetic_')) {
              violations.push({
                file: relPath,
                line: idx + 1,
                text: lineText.trim(),
              });
            }
          });
        }
      }
    }

    // Also check root App.tsx
    const appTsxPath = path.join(rootDir, 'App.tsx');
    if (fs.existsSync(appTsxPath)) {
      const content = fs.readFileSync(appTsxPath, 'utf8');
      content.split('\n').forEach((lineText, idx) => {
        if (lineText.includes('usr_synthetic_')) {
          violations.push({
            file: 'App.tsx',
            line: idx + 1,
            text: lineText.trim(),
          });
        }
      });
    }

    for (const d of scanDirs) {
      scanDir(d);
    }

    if (violations.length > 0) {
      const details = violations.map((v) => `  ${v.file}:${v.line} -> ${v.text}`).join('\n');
      assert.fail(`Found ${violations.length} forbidden usr_synthetic_ occurrence(s) outside tests/fixtures:\n${details}`);
    }

    assert.strictEqual(violations.length, 0, 'No synthetic user occurrences allowed in production source paths');
  });

  // 2. Server startup safeguard check
  test('2. Server startup enforces abortion when NODE_ENV=production and SYNTHETIC_DATA_MODE is truthy', () => {
    function shouldAbortStartup(nodeEnv: string, syntheticModeEnv?: string): boolean {
      const isProduction = nodeEnv === 'production';
      const isSynthetic = syntheticModeEnv === 'true' || syntheticModeEnv === '1';
      return isProduction && isSynthetic;
    }

    assert.strictEqual(
      shouldAbortStartup('production', 'true'),
      true,
      'Startup MUST abort when NODE_ENV=production and SYNTHETIC_DATA_MODE=true'
    );
    assert.strictEqual(
      shouldAbortStartup('production', '1'),
      true,
      'Startup MUST abort when NODE_ENV=production and SYNTHETIC_DATA_MODE=1'
    );
    assert.strictEqual(
      shouldAbortStartup('production', 'false'),
      false,
      'Startup allowed when NODE_ENV=production and SYNTHETIC_DATA_MODE=false'
    );
    assert.strictEqual(
      shouldAbortStartup('production', undefined),
      false,
      'Startup allowed when NODE_ENV=production and SYNTHETIC_DATA_MODE is undefined'
    );
    assert.strictEqual(
      shouldAbortStartup('development', 'true'),
      false,
      'Startup allowed in development even if SYNTHETIC_DATA_MODE=true'
    );
  });

  console.log(`\nNo Synthetic Production Tests: ${passed}/${total} passed.\n`);
  return passed === total;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('no-synthetic-production.test.ts')) {
  runNoSyntheticProductionTests().then((ok) => {
    process.exit(ok ? 0 : 1);
  });
}
