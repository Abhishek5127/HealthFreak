"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RetentionService = void 0;
const supabaseClient_js_1 = require("../db/supabaseClient.js");
const bulkSyncService_js_1 = require("./bulkSyncService.js");
class RetentionService {
    /**
     * Evaluates retention policy and performs safe rolling-window cleanup.
     * If RETENTION_DELETE_ENABLED is not 'true', operates purely in DRY-RUN mode.
     */
    static async executeRetentionCycle() {
        const isDeleteEnabled = process.env.RETENTION_DELETE_ENABLED === 'true';
        const retentionDays = bulkSyncService_js_1.BulkSyncService.getRetentionDays();
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        const report = {
            dryRun: !isDeleteEnabled,
            retentionDays,
            eligibleDailySnapshots: 0,
            deletedDailySnapshots: 0,
            retainedPermanentWeighIns: 0,
            retainedCompletedCalls: 0,
            deletedStaleCalls: 0,
            guardedPeriodsChecked: 0,
            errors: [],
        };
        if (!pool) {
            report.errors.push('Database pool unavailable');
            return report;
        }
        try {
            // 1. Calculate cutoff date (NOW() - retentionDays)
            const cutoffRes = await pool.query(`SELECT (CURRENT_DATE - ($1 || ' days')::interval)::date AS cutoff;`, [retentionDays]);
            const cutoffDate = cutoffRes.rows[0]?.cutoff;
            // 2. Count permanent weigh-ins (these are NEVER deleted)
            const weighInRes = await pool.query(`SELECT COUNT(*)::int AS count FROM health_measurements WHERE measurement_type = 'weight';`);
            report.retainedPermanentWeighIns = weighInRes.rows[0]?.count || 0;
            // 3. Find candidate daily_health_snapshots older than cutoff
            const candidateSnapsRes = await pool.query(`SELECT id, user_id, local_date FROM daily_health_snapshots
         WHERE local_date < $1
         ORDER BY local_date ASC;`, [cutoffDate]);
            const candidates = candidateSnapsRes.rows;
            report.eligibleDailySnapshots = candidates.length;
            const safeToDeleteIds = [];
            // 4. Verify safety guards for each candidate:
            // Enclosing week AND month must be finalized in health_period_summaries
            for (const cand of candidates) {
                report.guardedPeriodsChecked++;
                const guardRes = await pool.query(`SELECT 
             COUNT(CASE WHEN period_type = 'week' AND finalized_at IS NOT NULL THEN 1 END)::int AS finalized_weeks,
             COUNT(CASE WHEN period_type = 'month' AND finalized_at IS NOT NULL THEN 1 END)::int AS finalized_months
           FROM health_period_summaries
           WHERE user_id = $1
             AND period_start <= $2
             AND period_end >= $2;`, [cand.user_id, cand.local_date]);
                const finalizedWeeks = guardRes.rows[0]?.finalized_weeks || 0;
                const finalizedMonths = guardRes.rows[0]?.finalized_months || 0;
                // Both weekly and monthly summaries must be finalized before daily raw row can be deleted
                if (finalizedWeeks >= 1 && finalizedMonths >= 1) {
                    safeToDeleteIds.push(cand.id);
                }
            }
            // 5. Deletion of snapshots (or dry-run logging)
            if (safeToDeleteIds.length > 0) {
                if (isDeleteEnabled) {
                    const client = await pool.connect();
                    try {
                        await client.query('BEGIN');
                        const delRes = await client.query(`DELETE FROM daily_health_snapshots WHERE id = ANY($1::uuid[]) RETURNING id;`, [safeToDeleteIds]);
                        await client.query('COMMIT');
                        report.deletedDailySnapshots = delRes.rowCount || 0;
                    }
                    catch (delErr) {
                        await client.query('ROLLBACK');
                        report.errors.push(`Rollback on snapshot delete: ${delErr.message}`);
                    }
                    finally {
                        client.release();
                    }
                }
                else {
                    console.log(`[RetentionService] (DRY-RUN) ${safeToDeleteIds.length} daily snapshots verified for deletion (older than ${cutoffDate}). RETENTION_DELETE_ENABLED=false.`);
                }
            }
            // 6. Call Transcripts: Keep-last-3 completed calls per user rule
            const usersRes = await pool.query(`SELECT DISTINCT user_id FROM calls WHERE status = 'completed';`);
            for (const u of usersRes.rows) {
                const userCallsRes = await pool.query(`SELECT id FROM calls
           WHERE user_id = $1 AND status = 'completed'
           ORDER BY started_at DESC;`, [u.user_id]);
                const allCalls = userCallsRes.rows;
                const keepCalls = allCalls.slice(0, 3);
                const purgeCalls = allCalls.slice(3);
                report.retainedCompletedCalls += keepCalls.length;
                if (purgeCalls.length > 0) {
                    const purgeIds = purgeCalls.map((c) => c.id);
                    report.deletedStaleCalls += purgeIds.length;
                    if (isDeleteEnabled) {
                        const client = await pool.connect();
                        try {
                            await client.query('BEGIN');
                            // Purge transcript turns older than the last 3 completed calls
                            await client.query(`DELETE FROM call_transcript_turns WHERE call_id = ANY($1::text[]);`, [purgeIds]);
                            await client.query('COMMIT');
                        }
                        catch (callDelErr) {
                            await client.query('ROLLBACK');
                            report.errors.push(`Rollback on transcript purge: ${callDelErr.message}`);
                        }
                        finally {
                            client.release();
                        }
                    }
                    else {
                        console.log(`[RetentionService] (DRY-RUN) User ${u.user_id}: Keeping 3 latest calls, ${purgeIds.length} older call transcripts eligible for purge.`);
                    }
                }
            }
        }
        catch (err) {
            report.errors.push(`Retention cycle error: ${err.message}`);
        }
        return report;
    }
}
exports.RetentionService = RetentionService;
