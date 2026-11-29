import assert from 'assert';
import { fileURLToPath } from 'url';
import { PeriodRollupService } from '../src/services/periodRollupService.js';
import { RetentionService } from '../src/services/retentionService.js';

export async function runRetentionAndRollupTests(): Promise<void> {
  console.log('--- RUNNING RETENTION & PERIOD ROLLUP TESTS ---');

  // Test 1: Weekly boundaries Monday-Sunday
  {
    // Test on a known Wednesday: 2026-11-18
    const wednesday = new Date('2026-11-18T10:00:00Z');
    const week = PeriodRollupService.getWeekBoundaries(wednesday);

    assert.strictEqual(week.period_start, '2026-11-16', 'Monday should be 2026-11-16');
    assert.strictEqual(week.period_end, '2026-11-22', 'Sunday should be 2026-11-22');
    assert.strictEqual(week.days_in_period, 7, 'Days in week must be 7');
    console.log('  ✓ Test 1: Weekly boundaries Monday-Sunday correct');
  }

  // Test 2: Monthly boundaries
  {
    const novMid = new Date('2026-11-15T10:00:00Z');
    const month = PeriodRollupService.getMonthBoundaries(novMid);

    assert.strictEqual(month.period_start, '2026-11-01', 'First day should be 2026-11-01');
    assert.strictEqual(month.period_end, '2026-11-30', 'Last day of November should be 2026-11-30');
    assert.strictEqual(month.days_in_period, 30, 'November has 30 days');
    console.log('  ✓ Test 2: Monthly boundaries correct');
  }

  // Test 3: Retention safe dry-run mode
  {
    delete process.env.RETENTION_DELETE_ENABLED;
    const report = await RetentionService.executeRetentionCycle();

    assert.strictEqual(report.dryRun, true, 'Default mode must be dry-run');
    assert.strictEqual(report.deletedDailySnapshots, 0, 'No rows deleted in dry-run mode');
    assert.strictEqual(report.retentionDays, 35, 'Default retention should be 35 days');
    console.log('  ✓ Test 3: Retention engine defaults to safe dry-run mode (0 deleted)');
  }

  console.log('--- ALL RETENTION & ROLLUP TESTS PASSED ---\n');
}

// Standalone runner
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  runRetentionAndRollupTests()
    .then(() => {
      process.exit(0);
    })
    .catch((err) => {
      console.error('Retention and rollup tests failed:', err);
      process.exit(1);
    });
}
