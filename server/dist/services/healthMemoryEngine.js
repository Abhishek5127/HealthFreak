"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.HealthMemoryEngine = void 0;
const supabaseClient_js_1 = require("../db/supabaseClient.js");
const labReportStore_js_1 = require("../db/labReportStore.js");
const purgeService_js_1 = require("../coach/memory/purgeService.js");
const sessionService_js_1 = require("../onboarding/sessionService.js");
const coachContextService_js_1 = require("./coachContextService.js");
const secondaryMemoryCache = new Map();
const SECONDARY_MEMORY_TTL_MS = 45_000;
class HealthMemoryEngine {
    static cacheListenerRegistered = (() => {
        (0, coachContextService_js_1.onCoachContextCacheInvalidated)((uid) => HealthMemoryEngine.invalidateSecondaryCache(uid));
        return true;
    })();
    static invalidateSecondaryCache(userId) {
        if (userId)
            secondaryMemoryCache.delete(userId);
    }
    /**
     * Intelligently retrieves and ranks memories based on user message semantic context.
     * Execution budget: < 35 ms.
     */
    static async getRelevantContext(userId, currentMessage, activityContext) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        const lower = currentMessage.toLowerCase();
        // 1. Determine message topic relevance
        const isWorkoutOrMovement = lower.includes('run') ||
            lower.includes('walk') ||
            lower.includes('knee') ||
            lower.includes('pain') ||
            lower.includes('dard') ||
            lower.includes('leg') ||
            lower.includes('workout') ||
            lower.includes('gym') ||
            lower.includes('exercise') ||
            lower.includes('squat');
        const isDietOrMeal = lower.includes('dinner') ||
            lower.includes('lunch') ||
            lower.includes('breakfast') ||
            lower.includes('khana') ||
            lower.includes('food') ||
            lower.includes('eat') ||
            lower.includes('diet') ||
            lower.includes('protein') ||
            lower.includes('calorie');
        const isSleepOrRecovery = lower.includes('sleep') ||
            lower.includes('tired') ||
            lower.includes('thak') ||
            lower.includes('neend') ||
            lower.includes('exhaust');
        let activeIssues = [];
        let historicalIssues = [];
        let commitments = [];
        const cachedSec = secondaryMemoryCache.get(userId);
        const hasFreshSecondary = Boolean(cachedSec && Date.now() - cachedSec.cachedAt < SECONDARY_MEMORY_TTL_MS);
        // Run independent DB lookups in ONE Promise.all; when secondary cache is warm, reuse
        // builtPack.open_issues (which is ALWAYS fetched fresh by CoachContextService) + cached notes/reports!
        const [builtPack, issuesRes, notesRes, dbReports] = await Promise.all([
            coachContextService_js_1.CoachContextService.buildContextPack(userId).catch(() => undefined),
            pool && !hasFreshSecondary
                ? pool
                    .query(`SELECT id, title, category, severity, status, first_reported_at, last_mentioned_at, mention_count, resolved_at, notes
               FROM user_issues
               WHERE user_id = $1
               ORDER BY last_mentioned_at DESC
               LIMIT 10;`, [userId])
                    .catch((err) => {
                    console.warn('[HealthMemoryEngine] DB issues retrieval notice:', err.message);
                    return { rows: [] };
                })
                : Promise.resolve({ rows: [] }),
            pool && !hasFreshSecondary
                ? pool
                    .query(`SELECT note FROM call_notes
               WHERE user_id = $1 AND checkpoint_type = 'commitment_made'
               ORDER BY created_at DESC LIMIT 3;`, [userId])
                    .catch((err) => {
                    console.warn('[HealthMemoryEngine] DB notes retrieval notice:', err.message);
                    return { rows: [] };
                })
                : Promise.resolve({ rows: [] }),
            hasFreshSecondary
                ? Promise.resolve(cachedSec.dbReports)
                : userId && userId !== 'default'
                    ? labReportStore_js_1.LabReportStore.getInstance().getReportsForUser(userId, 3).catch(() => [])
                    : Promise.resolve([]),
        ]);
        if (hasFreshSecondary && cachedSec) {
            historicalIssues = [...cachedSec.historicalIssues];
            commitments = [...cachedSec.commitments];
            if (builtPack?.open_issues?.length) {
                activeIssues = builtPack.open_issues.map((i) => ({
                    id: i.id,
                    title: i.title,
                    category: i.category,
                    severity: i.severity,
                    firstReported: i.last_mentioned || 'earlier',
                    lastMentioned: i.last_mentioned || 'recently',
                    mentionCount: 1,
                    notes: [],
                }));
            }
        }
        else {
            for (const row of issuesRes.rows) {
                if (row.status === 'open' || row.status === 'improving') {
                    activeIssues.push({
                        id: row.id,
                        title: row.title,
                        category: row.category,
                        severity: row.severity,
                        firstReported: row.first_reported_at ? new Date(row.first_reported_at).toLocaleDateString() : 'earlier',
                        lastMentioned: row.last_mentioned_at ? new Date(row.last_mentioned_at).toLocaleDateString() : 'recently',
                        mentionCount: row.mention_count || 1,
                        notes: Array.isArray(row.notes) ? row.notes.slice(-2).map((n) => typeof n === 'string' ? n : n.text || JSON.stringify(n)) : [],
                    });
                }
                else if (row.status === 'resolved') {
                    historicalIssues.push({
                        id: row.id,
                        title: row.title,
                        category: row.category,
                        resolvedAt: row.resolved_at ? new Date(row.resolved_at).toLocaleDateString() : 'earlier',
                    });
                }
            }
            commitments = notesRes.rows.map((r) => r.note);
            if (pool) {
                secondaryMemoryCache.set(userId, {
                    historicalIssues,
                    commitments,
                    dbReports,
                    cachedAt: Date.now(),
                });
            }
        }
        // Relevance filtering: Only include orthopedic pain when relevant to movement or if user mentions pain
        if (isDietOrMeal && !isWorkoutOrMovement && !lower.includes('pain') && !lower.includes('knee')) {
            // Do not clutter nutrition query with knee pain
            activeIssues = activeIssues.filter((i) => i.category !== 'pain' && i.category !== 'injury');
            historicalIssues = [];
        }
        // Format concise prompt snippet (guaranteed compact & grounded in committed health profile + daily snapshots + mood)
        const promptLines = [];
        const committedHealthProfile = builtPack?.health_profile ?? (await sessionService_js_1.OnboardingSessionService.getHealthProfile(userId));
        if (builtPack) {
            if (committedHealthProfile) {
                promptLines.push(coachContextService_js_1.CoachContextService.renderInstructionBlock(builtPack));
            }
        }
        else if (committedHealthProfile) {
            if (committedHealthProfile.allergies?.length) {
                promptLines.push(`ALLERGIES (NEVER SUGGEST): ${committedHealthProfile.allergies.join(', ')}`);
            }
            if (committedHealthProfile.intolerances?.length) {
                promptLines.push(`INTOLERANCES (NEVER TRIGGER): ${committedHealthProfile.intolerances.join(', ')}`);
            }
            if (committedHealthProfile.food_exclusions?.length) {
                promptLines.push(`EXCLUDED FOODS: ${committedHealthProfile.food_exclusions.join(', ')}`);
            }
            if ((0, sessionService_js_1.isExerciseClearancePending)(committedHealthProfile)) {
                promptLines.push('SAFETY GATE: exercise_clearance_required=true (withhold workouts until cleared).');
            }
        }
        if (committedHealthProfile) {
            // TODO: Implement explicit confirmed profile-update flow if a normal call introduces a new allergy, injury, or medical condition.
            promptLines.push('[NORMAL CALL BOUNDARY]: Onboarding is complete—never restart onboarding. If user mentions a new allergy, injury, or condition, respect it for this call only without silently overwriting health_profiles.');
        }
        const pastSessionNotes = [];
        if (builtPack?.last_call?.topics_covered?.length) {
            pastSessionNotes.push(`Last call (${builtPack.last_call.date || 'recent'}): discussed ${builtPack.last_call.topics_covered.join(', ')}`);
        }
        const openLoops = Array.from(new Set([...(builtPack?.last_call?.commitments || []), ...commitments].filter(Boolean)));
        if (activeIssues.length > 0) {
            promptLines.push('ACTIVE HEALTH ISSUES (Remember & show continuity):');
            activeIssues.forEach((issue) => {
                promptLines.push(`- [${issue.category.toUpperCase()}] ${issue.title} (Severity: ${issue.severity || 'mild'}, first reported ${issue.firstReported}, mentioned ${issue.mentionCount} times). Notes: ${issue.notes?.join('; ') || 'None'}.`);
            });
        }
        if (commitments.length > 0) {
            promptLines.push(`PREVIOUS COMMITMENTS AGREED TOGETHER: ${commitments.join('; ')}`);
        }
        if (activityContext) {
            promptLines.push(`TODAY'S ACTIVITY: ${activityContext.todaySteps || 0} / ${activityContext.stepGoal || 10000} steps, ${activityContext.caloriesBurned || 0} active kcal.`);
        }
        // Reuse prefetched stored medical/lab reports (DB + client fallback) so the AI coach can explain values, normal ranges & precautions
        const labSummaryParts = [];
        try {
            let savedReports = [...dbReports];
            const clientReports = Array.isArray(activityContext?.labReports)
                ? activityContext.labReports
                : [];
            if (clientReports.length > 0) {
                for (const cr of clientReports) {
                    if (cr && cr.id && !savedReports.some((r) => r.id === cr.id)) {
                        savedReports.push(cr);
                        if (userId && userId !== 'default') {
                            labReportStore_js_1.LabReportStore.getInstance().saveReport(userId, cr).catch(() => { });
                        }
                    }
                }
                savedReports = savedReports.slice(0, 3);
            }
            if (savedReports.length > 0) {
                promptLines.push('STORED MEDICAL & LAB REPORTS (latest first):');
                savedReports.forEach((rep, rIdx) => {
                    const summaryLine = `${rIdx + 1}. "${rep.title}" (${rep.labName || 'Uploaded Report'}, Date: ${rep.date}): Summary: ${rep.summary || 'N/A'} | Precautions/Advice: ${rep.coachRecommendation || 'N/A'}`;
                    promptLines.push(summaryLine);
                    let fullReportStr = summaryLine;
                    if (Array.isArray(rep.biomarkers) && rep.biomarkers.length > 0) {
                        const markerText = rep.biomarkers
                            .slice(0, 20)
                            .map((b) => `${b.name}: ${b.value}${b.unit ? ' ' + b.unit : ''} (Normal: ${b.referenceRange}, Status: ${b.status}${b.insight ? `, Note: ${b.insight}` : ''})`)
                            .join(' | ');
                        promptLines.push(`   Findings: ${markerText}`);
                        fullReportStr += ` Findings: ${markerText}`;
                    }
                    labSummaryParts.push(fullReportStr);
                });
            }
        }
        catch (repErr) {
            console.warn('[HealthMemoryEngine] Lab report context warning:', repErr?.message);
        }
        return {
            activeIssues,
            historicalIssues,
            commitments,
            pastSessionNotes,
            openLoops,
            labReportsSummary: labSummaryParts.length > 0 ? labSummaryParts.join(' || ') : undefined,
            contextPack: builtPack,
            relevantDietaryPreferences: committedHealthProfile
                ? [
                    ...(committedHealthProfile.allergies || []).map((a) => `no_${a}`),
                    ...(committedHealthProfile.intolerances || []).map((i) => `${i}_free`),
                    ...(committedHealthProfile.food_exclusions || []).map((e) => `avoid_${e}`),
                ]
                : isDietOrMeal
                    ? ['Balanced protein intake', 'Home-cooked meals']
                    : [],
            todayActivity: activityContext,
            promptSnippet: promptLines.join('\n'),
        };
    }
    /**
     * Asynchronously ingests symptoms without blocking user turn.
     */
    static scheduleSymptomIngestion(userId, userMessage) {
        setImmediate(async () => {
            try {
                await this.processSymptomIngestion(userId, userMessage);
            }
            catch (err) {
                console.warn('[HealthMemoryEngine] Background ingestion error:', err?.message || err);
            }
        });
    }
    /**
     * Extracts structured symptoms and updates existing issues or creates new ones.
     */
    static async processSymptomIngestion(userId, message) {
        const lower = message.toLowerCase();
        const isResolution = /(theek ho gaya|theek hai|thik ho gaya|thik hai|theek ho gayi|thik ho gayi|ठीक हो गया|ठीक है|ठीक हो गई|ab dard nahi|dard nahi|no more pain|pain is gone|pain gone|completely solved|solved|all good|fully recovered|healed|no pain)/i.test(lower);
        const isImproving = /(thoda better|thoda theek|thoda thik|better now|getting better|improving|much better|pain kam|kam ho gaya|कम हो गया|थोड़ा बेहतर|थोड़ा ठीक)/i.test(lower);
        const symptoms = [];
        // Orthopedic / pain detection
        if ((lower.includes('knee') || lower.includes('joint')) && (lower.includes('pain') || lower.includes('dard') || lower.includes('swelling') || lower.includes('hurt') || isResolution || isImproving)) {
            symptoms.push({
                category: 'pain',
                title: 'Right knee discomfort and swelling',
                bodyPart: 'knee',
                severity: lower.includes('severe') || lower.includes('bahut') ? 'severe' : 'mild',
                trigger: lower.includes('run') ? 'running' : lower.includes('jump') ? 'jumping' : 'daily movement',
                rawMention: message,
            });
        }
        else if (lower.includes('back') && (lower.includes('pain') || lower.includes('dard') || lower.includes('stiff') || lower.includes('hurt') || isResolution || isImproving)) {
            symptoms.push({
                category: 'pain',
                title: 'Lower back stiffness and discomfort',
                bodyPart: 'back',
                severity: 'mild',
                trigger: lower.includes('sit') || lower.includes('desk') ? 'prolonged sitting' : 'exercise',
                rawMention: message,
            });
        }
        else if ((lower.includes('shoulder') || lower.includes('neck')) && (lower.includes('pain') || lower.includes('dard') || lower.includes('strain') || isResolution || isImproving)) {
            symptoms.push({
                category: 'pain',
                title: 'Shoulder/neck strain',
                bodyPart: lower.includes('neck') ? 'neck' : 'shoulder',
                severity: 'mild',
                rawMention: message,
            });
        }
        // Fatigue / sleep detection
        if (lower.includes('sleep') && (lower.includes('hour') || lower.includes('less') || lower.includes('neend') || lower.includes('wake'))) {
            symptoms.push({
                category: 'sleep',
                title: 'Disturbed sleep pattern',
                severity: 'mild',
                rawMention: message,
            });
        }
        else if (lower.includes('tired') || lower.includes('exhaust') || lower.includes('fatigue') || lower.includes('thak') || ((lower.includes('energy') || lower.includes('thakan')) && (lower.includes('low') || lower.includes('kam') || lower.includes('nahi') || lower.includes('down') || lower.includes('poor')))) {
            symptoms.push({
                category: 'energy',
                title: 'Low energy & physical fatigue',
                severity: 'mild',
                rawMention: message,
            });
        }
        if (symptoms.length === 0)
            return;
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        for (const symptom of symptoms) {
            if (!pool)
                continue;
            try {
                // Check for existing issue with same category and body part
                const existingRes = await pool.query(`SELECT id, mention_count, notes, status FROM user_issues
           WHERE user_id = $1 AND category = $2 AND title ILIKE $3 AND status IN ('open', 'improving')
           LIMIT 1;`, [userId, symptom.category, `%${symptom.bodyPart || symptom.category}%`]);
                if (existingRes.rows.length > 0) {
                    const existing = existingRes.rows[0];
                    const currentNotes = Array.isArray(existing.notes) ? existing.notes : [];
                    currentNotes.push({
                        date: new Date().toISOString(),
                        mention: symptom.rawMention,
                        trigger: symptom.trigger,
                    });
                    if (isResolution) {
                        // Resolution: set status = resolved, set resolved_at = NOW(), DO NOT increment mention_count or update last_mentioned_at
                        await pool.query(`UPDATE user_issues
               SET status = 'resolved',
                   resolved_at = NOW(),
                   notes = $1::jsonb,
                   updated_at = NOW()
               WHERE id = $2;`, [JSON.stringify(currentNotes), existing.id]);
                        console.log(`[HealthMemoryEngine] Resolved issue ${existing.id} from user message`);
                        coachContextService_js_1.CoachContextService.invalidateUserCache(userId);
                    }
                    else if (isImproving) {
                        // Improvement: set status = improving, DO NOT increment mention_count or update last_mentioned_at
                        await pool.query(`UPDATE user_issues
               SET status = 'improving',
                   notes = $1::jsonb,
                   updated_at = NOW()
               WHERE id = $2;`, [JSON.stringify(currentNotes), existing.id]);
                        console.log(`[HealthMemoryEngine] Marked issue ${existing.id} as improving`);
                        coachContextService_js_1.CoachContextService.invalidateUserCache(userId);
                    }
                    else {
                        // Active complaint: increment mention count and update last_mentioned_at
                        const newCount = (existing.mention_count || 1) + 1;
                        await pool.query(`UPDATE user_issues
               SET last_mentioned_at = NOW(),
                   mention_count = $1,
                   notes = $2::jsonb,
                   updated_at = NOW()
               WHERE id = $3;`, [newCount, JSON.stringify(currentNotes), existing.id]);
                        console.log(`[HealthMemoryEngine] Updated existing issue ${existing.id} (mention count: ${newCount})`);
                        coachContextService_js_1.CoachContextService.invalidateUserCache(userId);
                    }
                }
                else if (!isResolution && !isImproving) {
                    // INSERT new issue only if it is NOT a resolution/improvement message
                    const notes = [{ date: new Date().toISOString(), mention: symptom.rawMention, trigger: symptom.trigger }];
                    await pool.query(`INSERT INTO user_issues (user_id, title, category, severity, status, first_reported_at, last_mentioned_at, mention_count, notes)
             VALUES ($1, $2, $3, $4, 'open', NOW(), NOW(), 1, $5::jsonb);`, [userId, symptom.title, symptom.category, symptom.severity || 'mild', JSON.stringify(notes)]);
                    console.log(`[HealthMemoryEngine] Created new structured issue for user ${userId}: "${symptom.title}"`);
                    coachContextService_js_1.CoachContextService.invalidateUserCache(userId);
                }
            }
            catch (err) {
                console.warn('[HealthMemoryEngine] Database update error:', err.message);
            }
        }
    }
    /**
     * Updates an issue's status (open, improving, resolved), scoped by userId.
     * Resolving sets resolved_at = NOW().
     */
    static async updateIssueStatus(userId, issueRef, status, note) {
        const pool = supabaseClient_js_1.SupabaseDb.getPool();
        if (!pool)
            return null;
        if (!['open', 'improving', 'resolved'].includes(status)) {
            throw new Error(`Invalid status "${status}". Allowed: open, improving, resolved`);
        }
        // Clean prefix like "[id:xxxxxxxx]" or bare id/prefix/title
        const cleanRef = issueRef.replace(/^\[id:/i, '').replace(/\]$/, '').trim();
        const findRes = await pool.query(`SELECT id, notes FROM user_issues
       WHERE user_id = $1 AND status IN ('open', 'improving') AND (id = $2 OR id ILIKE $3 OR title ILIKE $4)
       LIMIT 1;`, [userId, cleanRef, `${cleanRef}%`, `%${cleanRef}%`]);
        if (findRes.rows.length === 0) {
            return null;
        }
        const issue = findRes.rows[0];
        const notes = Array.isArray(issue.notes) ? issue.notes : [];
        if (note) {
            notes.push({
                date: new Date().toISOString(),
                mention: note,
                statusChange: status,
            });
        }
        if (status === 'resolved') {
            const purgeRes = await purgeService_js_1.MemoryPurgeService.purgeResolvedIssue(userId, issue.id);
            coachContextService_js_1.CoachContextService.invalidateUserCache(userId);
            return { id: issue.id, status: 'resolved', purged: true, details: purgeRes };
        }
        const updateRes = await pool.query(`UPDATE user_issues
       SET status = $1,
           resolved_at = NULL,
           notes = $2::jsonb,
           updated_at = NOW()
       WHERE id = $3 AND user_id = $4
       RETURNING *;`, [status, JSON.stringify(notes), issue.id, userId]);
        coachContextService_js_1.CoachContextService.invalidateUserCache(userId);
        return updateRes.rows[0];
    }
}
exports.HealthMemoryEngine = HealthMemoryEngine;
