import assert from 'assert';
import {
  safeCompareSecrets,
  validateProductionSecrets,
  OLD_DEFAULT_HMAC_SECRET,
  getCoachHmacSecret,
} from '../src/config/secrets.js';
import fs from 'fs';
import path from 'path';

/**
 * SECRETS & TIMING SAFE SECURITY TEST SUITE (Fix #19)
 * Verifies constant-time secret comparison, HMAC secret length and default rejection in production,
 * and scanning for forbidden fallback defaults.
 */
export async function runSecretValidationTests(): Promise<boolean> {
  console.log('\n===============================================================');
  console.log('       SECRETS & TIMING-SAFE VALIDATION SUITE (Fix #19)');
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

  // 1. Constant-time secret comparison
  test('1. safeCompareSecrets verifies matching secrets and safely rejects mismatches', () => {
    const secret = 'super_secret_production_key_32_chars_long!';
    assert.strictEqual(safeCompareSecrets(secret, secret), true, 'Identical secrets must match');
    assert.strictEqual(safeCompareSecrets(secret, 'wrong_secret'), false, 'Different secret must fail');
    assert.strictEqual(safeCompareSecrets(secret, secret + 'x'), false, 'Different length must fail');
    assert.strictEqual(safeCompareSecrets(null, secret), false, 'Null must fail');
    assert.strictEqual(safeCompareSecrets(undefined, undefined), false, 'Undefined must fail');
    assert.strictEqual(safeCompareSecrets('', ''), false, 'Empty string must fail');
  });

  // 2. Production secret validation
  test('2. validateProductionSecrets strictly enforces production secret security', () => {
    // A. Missing secret in production
    const missing = validateProductionSecrets({ NODE_ENV: 'production' });
    assert.strictEqual(missing.valid, false, 'Missing secret must be invalid in production');
    assert.ok(missing.errors.some((e) => e.includes('missing')));

    // B. Old default secret in production
    const oldDefault = validateProductionSecrets({
      NODE_ENV: 'production',
      COACH_HMAC_SECRET: OLD_DEFAULT_HMAC_SECRET,
    });
    assert.strictEqual(oldDefault.valid, false, 'Old default secret must be invalid in production');
    assert.ok(oldDefault.errors.some((e) => e.includes('cannot use old default')));

    // C. Secret shorter than 32 characters in production
    const tooShort = validateProductionSecrets({
      NODE_ENV: 'production',
      COACH_HMAC_SECRET: 'short_key_16_chr',
    });
    assert.strictEqual(tooShort.valid, false, 'Secret < 32 chars must be invalid in production');
    assert.ok(tooShort.errors.some((e) => e.includes('at least 32 characters')));

    // D. Valid 32+ character secret in production
    const valid = validateProductionSecrets({
      NODE_ENV: 'production',
      COACH_HMAC_SECRET: 'a_very_secure_and_long_production_hmac_secret_key_12345',
    });
    assert.strictEqual(valid.valid, true, 'Valid 32+ char secret must pass');
    assert.strictEqual(valid.errors.length, 0);

    // E. Non-production allows development
    const devValid = validateProductionSecrets({ NODE_ENV: 'development' });
    assert.strictEqual(devValid.valid, true, 'Development mode should pass validation');
  });

  // 3. Ephemeral secret generation in dev
  test('3. getCoachHmacSecret generates high-entropy random secret when missing in dev', () => {
    const originalEnv = process.env.COACH_HMAC_SECRET;
    const originalNodeEnv = process.env.NODE_ENV;
    try {
      delete process.env.COACH_HMAC_SECRET;
      process.env.NODE_ENV = 'development';

      const ephemeral = getCoachHmacSecret();
      assert.ok(ephemeral, 'Must return generated ephemeral secret');
      assert.ok(ephemeral.length >= 32, 'Ephemeral secret must be >= 32 chars');
    } finally {
      process.env.COACH_HMAC_SECRET = originalEnv;
      process.env.NODE_ENV = originalNodeEnv;
    }
  });

  // 4. Assert old default secret is never hardcoded as a fallback in server source code
  test('4. Old default secret string is not hardcoded as fallback in server source files', () => {
    const serverSrcDir = path.resolve(__dirname, '../src');
    const violations: string[] = [];

    function scanDir(dir: string) {
      const files = fs.readdirSync(dir, { withFileTypes: true });
      for (const f of files) {
        const full = path.join(dir, f.name);
        if (f.isDirectory()) {
          scanDir(full);
        } else if (f.isFile() && f.name.endsWith('.ts') && f.name !== 'secrets.ts') {
          const content = fs.readFileSync(full, 'utf8');
          if (content.includes(OLD_DEFAULT_HMAC_SECRET)) {
            violations.push(path.relative(serverSrcDir, full));
          }
        }
      }
    }

    scanDir(serverSrcDir);
    assert.strictEqual(violations.length, 0, `Forbidden default secret found in: ${violations.join(', ')}`);
  });

  console.log(`\nSecret Validation Tests: ${passed}/${total} passed.\n`);
  return passed === total;
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('secret-validation.test.ts')) {
  runSecretValidationTests().then((ok) => {
    process.exit(ok ? 0 : 1);
  });
}
