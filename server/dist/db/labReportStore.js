"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.LabReportStore = void 0;
const supabaseClient_js_1 = require("./supabaseClient.js");
class LabReportStore {
    static instance;
    memoryStore = new Map();
    tableEnsured = false;
    static getInstance() {
        if (!LabReportStore.instance) {
            LabReportStore.instance = new LabReportStore();
        }
        return LabReportStore.instance;
    }
    async ensureTable() {
        if (this.tableEnsured)
            return;
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool)
            return;
        await pool.query(`
      CREATE TABLE IF NOT EXISTS lab_reports (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        report_date TEXT NOT NULL,
        lab_name TEXT NOT NULL DEFAULT 'Uploaded Report',
        file_name TEXT,
        summary TEXT NOT NULL DEFAULT '',
        coach_recommendation TEXT NOT NULL DEFAULT '',
        biomarkers JSONB NOT NULL DEFAULT '[]'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_lab_reports_user_created
        ON lab_reports (user_id, created_at DESC);
    `);
        this.tableEnsured = true;
    }
    async saveReport(userId, report, fileName) {
        const saved = {
            ...report,
            userId,
            fileName: fileName || report.fileName,
            createdAt: new Date().toISOString(),
        };
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (pool) {
            await this.ensureTable();
            await pool.query(`INSERT INTO lab_reports (
          id, user_id, title, report_date, lab_name, file_name,
          summary, coach_recommendation, biomarkers
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
        ON CONFLICT (id) DO UPDATE SET
          title = EXCLUDED.title,
          report_date = EXCLUDED.report_date,
          lab_name = EXCLUDED.lab_name,
          file_name = EXCLUDED.file_name,
          summary = EXCLUDED.summary,
          coach_recommendation = EXCLUDED.coach_recommendation,
          biomarkers = EXCLUDED.biomarkers`, [
                saved.id,
                userId,
                saved.title,
                saved.date,
                saved.labName,
                saved.fileName || null,
                saved.summary,
                saved.coachRecommendation,
                JSON.stringify(saved.biomarkers || []),
            ]);
            return saved;
        }
        const existing = this.memoryStore.get(userId) || [];
        this.memoryStore.set(userId, [saved, ...existing].slice(0, 20));
        return saved;
    }
    async getReportsForUser(userId, limit = 20) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (pool) {
            await this.ensureTable();
            const res = await pool.query(`SELECT id, user_id, title, report_date, lab_name, file_name,
                summary, coach_recommendation, biomarkers, created_at
         FROM lab_reports
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT $2`, [userId, limit]);
            return res.rows.map((row) => ({
                id: row.id,
                userId: row.user_id,
                title: row.title,
                date: row.report_date,
                labName: row.lab_name || 'Uploaded Report',
                fileName: row.file_name || undefined,
                summary: row.summary || '',
                coachRecommendation: row.coach_recommendation || '',
                biomarkers: Array.isArray(row.biomarkers) ? row.biomarkers : [],
                createdAt: row.created_at ? new Date(row.created_at).toISOString() : undefined,
            }));
        }
        return (this.memoryStore.get(userId) || []).slice(0, limit);
    }
    async deleteReport(userId, reportId) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (pool) {
            await this.ensureTable();
            const res = await pool.query(`DELETE FROM lab_reports WHERE id = $1 AND user_id = $2`, [reportId, userId]);
            return (res.rowCount || 0) > 0;
        }
        const existing = this.memoryStore.get(userId) || [];
        const next = existing.filter((r) => r.id !== reportId);
        this.memoryStore.set(userId, next);
        return next.length !== existing.length;
    }
}
exports.LabReportStore = LabReportStore;
