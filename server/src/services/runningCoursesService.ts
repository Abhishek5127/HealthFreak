import fs from 'fs';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { Pool } from 'pg';
import { SupabaseDb } from '../db/supabaseClient.js';

export interface TracePointInput {
  lat: number;
  lng: number;
  elevationM?: number;
  accuracyM?: number | null;
  timestampMs?: number | null;
}

interface PopularityThresholds {
  maxAccuracyMeters: number;
  maxSpeedMps: number;
  minRunDistanceMeters: number;
  trimStartEndMeters: number;
  matchRadiusMeters: number;
  minSegmentCoverageRatio: number;
}

function loadPopularityThresholds(): PopularityThresholds {
  const candidates = [
    path.resolve(process.cwd(), 'src/features/running/running_courses_config.json'),
    path.resolve(__dirname, '../../../src/features/running/running_courses_config.json'),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        const parsed = JSON.parse(fs.readFileSync(p, 'utf8'));
        if (parsed?.popularityProcessing) {
          return parsed.popularityProcessing as PopularityThresholds;
        }
      }
    } catch {}
  }
  return {
    maxAccuracyMeters: 25,
    maxSpeedMps: 6.5,
    minRunDistanceMeters: 500,
    trimStartEndMeters: 200,
    matchRadiusMeters: 20,
    minSegmentCoverageRatio: 0.5,
  };
}

export const POPULARITY_THRESHOLDS = loadPopularityThresholds();

export function haversineMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLng / 2);
  const c =
    s1 * s1 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * s2 * s2;
  return 2 * R * Math.atan2(Math.sqrt(c), Math.sqrt(Math.max(0, 1 - c)));
}

export function traceLengthMeters(points: Array<{ lat: number; lng: number }>): number {
  if (points.length < 2) return 0;
  let sum = 0;
  for (let i = 1; i < points.length; i += 1) {
    sum += haversineMeters(points[i - 1], points[i]);
  }
  return sum;
}

/**
 * Trims `trimStartM` from the start and `trimEndM` from the end along a polyline,
 * interpolating exact cut coordinates so start/end home locations never contribute.
 */
export function trimPolylineEndsMeters(
  points: TracePointInput[],
  trimStartM: number,
  trimEndM: number
): TracePointInput[] {
  if (points.length < 2) return [];
  const cum: number[] = [0];
  for (let i = 1; i < points.length; i += 1) {
    cum.push(cum[i - 1] + haversineMeters(points[i - 1], points[i]));
  }
  const total = cum[cum.length - 1];
  const keepStart = trimStartM;
  const keepEnd = total - trimEndM;
  if (keepEnd - keepStart < 20) return [];

  const result: TracePointInput[] = [];
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const da = cum[i - 1];
    const db = cum[i];
    if (db < keepStart || da > keepEnd || db <= da) continue;

    const segLen = db - da;
    if (result.length === 0) {
      if (da < keepStart) {
        const r = Math.min(1, Math.max(0, (keepStart - da) / segLen));
        result.push({
          lat: a.lat + (b.lat - a.lat) * r,
          lng: a.lng + (b.lng - a.lng) * r,
        });
      } else {
        result.push({ lat: a.lat, lng: a.lng });
      }
    }

    if (db > keepEnd) {
      const r = Math.min(1, Math.max(0, (keepEnd - da) / segLen));
      result.push({
        lat: a.lat + (b.lat - a.lat) * r,
        lng: a.lng + (b.lng - a.lng) * r,
      });
      break;
    } else {
      result.push({ lat: b.lat, lng: b.lng });
    }
  }

  return result.length >= 2 ? result : [];
}

/**
 * Applies Phase 4 server-side quality & privacy filters:
 * - Drops points with accuracy worse than 25m
 * - Splits out stretches faster than 6.5 m/s (vehicle speeds)
 * - Requires >= 500m of valid running distance
 * - Trims first and last 200m before segment matching
 */
export function prepareTraceForPopularity(
  rawPoints: TracePointInput[],
  thresholds: PopularityThresholds = POPULARITY_THRESHOLDS
): {
  validDistanceM: number;
  trimmedSubTraces: TracePointInput[][];
} {
  const cleanCoords = rawPoints.filter(
    (p) =>
      Number.isFinite(p?.lat) &&
      Number.isFinite(p?.lng) &&
      Math.abs(p.lat) <= 90 &&
      Math.abs(p.lng) <= 180 &&
      (p.accuracyM === undefined || p.accuracyM === null || Number(p.accuracyM) <= thresholds.maxAccuracyMeters)
  );

  if (cleanCoords.length < 2) {
    return { validDistanceM: 0, trimmedSubTraces: [] };
  }

  // Split out vehicle-speed stretches (> 6.5 m/s)
  const stretches: TracePointInput[][] = [];
  let current: TracePointInput[] = [cleanCoords[0]];

  for (let i = 1; i < cleanCoords.length; i += 1) {
    const prev = current[current.length - 1];
    const next = cleanCoords[i];
    const dM = haversineMeters(prev, next);
    const tPrev = prev.timestampMs;
    const tNext = next.timestampMs;

    let isVehicle = false;
    if (
      typeof tPrev === 'number' &&
      typeof tNext === 'number' &&
      tNext > tPrev
    ) {
      const dtSec = (tNext - tPrev) / 1000;
      const speedMps = dM / dtSec;
      if (speedMps > thresholds.maxSpeedMps && dM > 15) {
        isVehicle = true;
      }
    }

    if (isVehicle) {
      if (current.length >= 2) stretches.push(current);
      current = [next];
    } else {
      current.push(next);
    }
  }
  if (current.length >= 2) stretches.push(current);

  const validDistanceM = stretches.reduce((acc, s) => acc + traceLengthMeters(s), 0);
  if (validDistanceM < thresholds.minRunDistanceMeters) {
    return { validDistanceM, trimmedSubTraces: [] };
  }

  // Trim first and last 200m globally across valid running stretches
  let remainingFrontTrim = thresholds.trimStartEndMeters;
  const frontTrimmed: TracePointInput[][] = [];
  for (const s of stretches) {
    const len = traceLengthMeters(s);
    if (remainingFrontTrim >= len) {
      remainingFrontTrim -= len;
      continue;
    }
    const cut = remainingFrontTrim > 0 ? trimPolylineEndsMeters(s, remainingFrontTrim, 0) : s;
    remainingFrontTrim = 0;
    if (cut.length >= 2) frontTrimmed.push(cut);
  }

  let remainingBackTrim = thresholds.trimStartEndMeters;
  const bothTrimmedRev: TracePointInput[][] = [];
  for (let i = frontTrimmed.length - 1; i >= 0; i -= 1) {
    const s = frontTrimmed[i];
    const len = traceLengthMeters(s);
    if (remainingBackTrim >= len) {
      remainingBackTrim -= len;
      continue;
    }
    const cut = remainingBackTrim > 0 ? trimPolylineEndsMeters(s, 0, remainingBackTrim) : s;
    remainingBackTrim = 0;
    if (cut.length >= 2) bothTrimmedRev.push(cut);
  }

  const trimmedSubTraces = bothTrimmedRev.reverse();
  return { validDistanceM, trimmedSubTraces };
}

export function pointsToLineStringWkt(points: Array<{ lat: number; lng: number }>): string {
  const coords = points.map((p) => `${Number(p.lng).toFixed(7)} ${Number(p.lat).toFixed(7)}`).join(', ');
  return `LINESTRING(${coords})`;
}

export function monthStartDateUtc(isoDate?: string): string {
  const d = isoDate ? new Date(isoDate) : new Date();
  const valid = Number.isNaN(d.getTime()) ? new Date() : d;
  const year = valid.getUTCFullYear();
  const month = String(valid.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}-01`;
}

export class RunningCoursesService {
  private static getPool(): Pool | null {
    return SupabaseDb.getPool();
  }

  public static async isAdmin(userId: string): Promise<boolean> {
    const pool = this.getPool();
    if (!pool) return false;
    const res = await pool.query(
      'SELECT 1 FROM public.running_admins WHERE user_id = $1 LIMIT 1;',
      [userId]
    );
    return (res.rowCount ?? 0) > 0;
  }

  public static async getUserSettings(userId: string): Promise<{
    helpImproveRoutes: boolean;
    isAdmin: boolean;
  }> {
    const pool = this.getPool();
    if (!pool) return { helpImproveRoutes: false, isAdmin: false };
    const [prefRes, adminFlag] = await Promise.all([
      pool.query(
        'SELECT help_improve_routes FROM public.running_user_settings WHERE user_id = $1 LIMIT 1;',
        [userId]
      ),
      this.isAdmin(userId),
    ]);
    return {
      helpImproveRoutes: Boolean(prefRes.rows[0]?.help_improve_routes),
      isAdmin: adminFlag,
    };
  }

  public static async setOptInPreference(
    userId: string,
    helpImproveRoutes: boolean
  ): Promise<{ helpImproveRoutes: boolean; deletedVisits: number }> {
    const pool = this.getPool();
    if (!pool) throw new Error('Database pool unavailable');

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO public.profiles (id, name, height_cm, created_at, updated_at)
         VALUES ($1, $2, NULL, NOW(), NOW())
         ON CONFLICT (id) DO NOTHING;`,
        [userId, userId.replace('usr_', '')]
      );
      await client.query(
        `INSERT INTO public.running_user_settings (user_id, help_improve_routes, updated_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (user_id) DO UPDATE SET
           help_improve_routes = EXCLUDED.help_improve_routes,
           updated_at = NOW();`,
        [userId, helpImproveRoutes]
      );

      let deletedVisits = 0;
      if (!helpImproveRoutes) {
        const delRes = await client.query(
          'DELETE FROM public.segment_visits WHERE user_id = $1;',
          [userId]
        );
        deletedVisits = delRes.rowCount ?? 0;
        await client.query(
          `UPDATE public.recorded_runs
              SET opt_in_contributed = FALSE, trimmed_geom = NULL
            WHERE user_id = $1;`,
          [userId]
        );
      }

      await client.query('COMMIT');
      return { helpImproveRoutes, deletedVisits };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  public static async deleteUserRunningData(userId: string): Promise<void> {
    const pool = this.getPool();
    if (!pool) return;
    await pool.query('DELETE FROM public.segment_visits WHERE user_id = $1;', [userId]);
    await pool.query('DELETE FROM public.recorded_runs WHERE user_id = $1;', [userId]);
    await pool.query('DELETE FROM public.running_user_settings WHERE user_id = $1;', [userId]);
  }

  public static async getViewportCourses(params: {
    minLng: number;
    minLat: number;
    maxLng: number;
    maxLat: number;
    zoom: number;
  }): Promise<any> {
    const pool = this.getPool();
    if (!pool) return { type: 'FeatureCollection', features: [] };
    const res = await pool.query(
      'SELECT public.get_running_courses($1, $2, $3, $4, $5) AS geojson;',
      [params.minLng, params.minLat, params.maxLng, params.maxLat, params.zoom]
    );
    return res.rows[0]?.geojson ?? { type: 'FeatureCollection', features: [] };
  }

  public static async getNearbyCourses(params: {
    lat: number;
    lng: number;
    radiusM?: number;
    minLenM?: number;
    maxLenM?: number | null;
  }): Promise<any[]> {
    const pool = this.getPool();
    if (!pool) return [];
    const res = await pool.query(
      'SELECT * FROM public.get_nearby_courses($1, $2, $3, $4, $5);',
      [
        params.lat,
        params.lng,
        params.radiusM ?? 10000,
        params.minLenM ?? 0,
        params.maxLenM ?? null,
      ]
    );
    return res.rows || [];
  }

  public static async recordCompletedRun(
    userId: string,
    payload: {
      id?: string;
      courseId?: string;
      courseName: string;
      startedAtIso?: string;
      durationSec: number;
      distanceKm: number;
      avgPaceSecPerKm?: number;
      caloriesBurned?: number;
      elevationGainM?: number;
      points: TracePointInput[];
    }
  ): Promise<{ runId: string; optInContributed: boolean; matchedSegmentCount: number }> {
    const pool = this.getPool();
    if (!pool) throw new Error('Database pool unavailable');

    const rawPoints = Array.isArray(payload.points) ? payload.points : [];
    const validRaw = rawPoints.filter(
      (p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng)
    );
    if (validRaw.length < 2) {
      return { runId: payload.id || `run_${uuidv4()}`, optInContributed: false, matchedSegmentCount: 0 };
    }

    const runId = payload.id || `run_${uuidv4()}`;
    const rawWkt = pointsToLineStringWkt(validRaw);
    const settings = await this.getUserSettings(userId);
    const prep = prepareTraceForPopularity(validRaw);
    const mergedTrimmed = prep.trimmedSubTraces.flat();
    const hasTrimmed = mergedTrimmed.length >= 2 && prep.trimmedSubTraces.length > 0;
    const visitMonth = monthStartDateUtc(payload.startedAtIso);

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO public.profiles (id, name, height_cm, created_at, updated_at)
         VALUES ($1, $2, NULL, NOW(), NOW())
         ON CONFLICT (id) DO NOTHING;`,
        [userId, userId.replace('usr_', '')]
      );

      let matchedSegmentCount = 0;
      const contributed = settings.helpImproveRoutes && hasTrimmed;
      const trimmedWkt = contributed ? pointsToLineStringWkt(mergedTrimmed) : null;

      await client.query(
        `INSERT INTO public.recorded_runs (
           id, user_id, course_id, course_name, started_at, duration_sec,
           distance_m, avg_pace_sec_per_km, calories_burned, elevation_gain_m,
           opt_in_contributed, raw_geom, trimmed_geom, created_at
         )
         VALUES (
           $1, $2, $3, $4, COALESCE($5::timestamptz, NOW()), $6,
           $7, $8, $9, $10, $11,
           ST_GeomFromText($12, 4326),
           CASE WHEN $13::text IS NOT NULL THEN ST_GeomFromText($13::text, 4326) ELSE NULL END,
           NOW()
         )
         ON CONFLICT (id) DO UPDATE SET
           opt_in_contributed = EXCLUDED.opt_in_contributed,
           trimmed_geom = EXCLUDED.trimmed_geom;`,
        [
          runId,
          userId,
          payload.courseId || null,
          payload.courseName || 'Outdoor Run',
          payload.startedAtIso || null,
          Math.max(0, Math.round(payload.durationSec || 0)),
          Math.max(0, Math.round((payload.distanceKm || 0) * 1000)),
          Number(payload.avgPaceSecPerKm || 0),
          Math.max(0, Math.round(payload.caloriesBurned || 0)),
          Math.max(0, Math.round(payload.elevationGainM || 0)),
          contributed,
          rawWkt,
          trimmedWkt,
        ]
      );

      if (contributed) {
        for (const sub of prep.trimmedSubTraces) {
          if (sub.length < 2) continue;
          const subWkt = pointsToLineStringWkt(sub);
          const matchRes = await client.query(
            `WITH trimmed AS (
               SELECT ST_GeomFromText($1, 4326) AS geom,
                      ST_GeomFromText($1, 4326)::geography AS geog
             ),
             buf AS (
               SELECT ST_Buffer(geog, $2)::geometry AS buf_geom, geog
               FROM trimmed
             ),
             candidates AS (
               SELECT
                 s.id,
                 LEAST(1.0,
                   ST_Length(ST_Intersection(s.geom, b.buf_geom)::geography) / GREATEST(s.length_m, 1.0)
                 ) AS covered_ratio
               FROM public.osm_candidate_segments s, buf b
               WHERE ST_DWithin(s.geom::geography, b.geog, $2)
             )
             INSERT INTO public.segment_visits (segment_id, user_id, visit_month, covered_ratio)
             SELECT id, $3, $4::date, covered_ratio
             FROM candidates
             WHERE covered_ratio >= $5
             ON CONFLICT (segment_id, user_id, visit_month) DO UPDATE SET
               covered_ratio = GREATEST(public.segment_visits.covered_ratio, EXCLUDED.covered_ratio)
             RETURNING segment_id;`,
            [
              subWkt,
              POPULARITY_THRESHOLDS.matchRadiusMeters,
              userId,
              visitMonth,
              POPULARITY_THRESHOLDS.minSegmentCoverageRatio,
            ]
          );
          matchedSegmentCount += matchRes.rowCount ?? 0;
        }
      }

      await client.query('COMMIT');
      return { runId, optInContributed: contributed, matchedSegmentCount };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  public static async suggestCourseFromRun(
    userId: string,
    payload: {
      name: string;
      surface?: string;
      notes?: string;
      points: TracePointInput[];
    }
  ): Promise<{ id: string; status: 'pending'; lengthM: number }> {
    const pool = this.getPool();
    if (!pool) throw new Error('Database pool unavailable');

    const prep = prepareTraceForPopularity(payload.points || []);
    const trimmedPts = prep.trimmedSubTraces.flat();
    if (trimmedPts.length < 2) {
      throw new Error(
        'Run must have at least 500m of valid running track after trimming start and end 200m.'
      );
    }

    const wkt = pointsToLineStringWkt(trimmedPts);
    const lengthM = Math.round(traceLengthMeters(trimmedPts));
    const id = `cur_${uuidv4()}`;

    await pool.query(
      `INSERT INTO public.curated_courses (
         id, name, surface, notes, status, source_kind, submitted_by, length_m, geom, created_at, updated_at
       )
       VALUES (
         $1, $2, $3, $4, 'pending', 'user_suggestion', $5, $6,
         ST_GeomFromText($7, 4326), NOW(), NOW()
       );`,
      [
        id,
        payload.name.trim(),
        (payload.surface || 'Mixed').trim(),
        (payload.notes || '').trim(),
        userId,
        Math.max(50, lengthM),
        wkt,
      ]
    );
    return { id, status: 'pending', lengthM };
  }

  public static async adminListCurated(adminUserId: string): Promise<any[]> {
    const pool = this.getPool();
    if (!pool) return [];
    if (!(await this.isAdmin(adminUserId))) {
      throw new Error('FORBIDDEN_ADMIN_ONLY');
    }
    const res = await pool.query(
      `SELECT id, name, surface, notes, status, source_kind, length_m,
              ST_AsGeoJSON(geom, 6)::jsonb AS geojson,
              created_at, updated_at, approved_at
       FROM public.curated_courses
       ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,
                created_at DESC
       LIMIT 100;`
    );
    return res.rows || [];
  }

  public static async adminCreateCourse(
    adminUserId: string,
    payload: {
      name: string;
      surface?: string;
      notes?: string;
      sourceKind?: 'admin_draw' | 'admin_run';
      points: Array<{ lat: number; lng: number }>;
    }
  ): Promise<{ id: string; status: 'approved'; lengthM: number }> {
    const pool = this.getPool();
    if (!pool) throw new Error('Database pool unavailable');
    if (!(await this.isAdmin(adminUserId))) {
      throw new Error('FORBIDDEN_ADMIN_ONLY');
    }

    const pts = (payload.points || []).filter(
      (p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng)
    );
    if (pts.length < 2) {
      throw new Error('At least 2 points are required to create a course.');
    }

    const wkt = pointsToLineStringWkt(pts);
    const lengthM = Math.max(20, Math.round(traceLengthMeters(pts)));
    const id = `cur_${uuidv4()}`;

    await pool.query(
      `INSERT INTO public.curated_courses (
         id, name, surface, notes, status, source_kind, submitted_by, approved_by, approved_at, length_m, geom, created_at, updated_at
       )
       VALUES (
         $1, $2, $3, $4, 'approved', $5, $6, $6, NOW(), $7,
         ST_GeomFromText($8, 4326), NOW(), NOW()
       );`,
      [
        id,
        payload.name.trim(),
        (payload.surface || 'Mixed').trim(),
        (payload.notes || '').trim(),
        payload.sourceKind || 'admin_draw',
        adminUserId,
        lengthM,
        wkt,
      ]
    );
    return { id, status: 'approved', lengthM };
  }

  public static async adminUpdateCourse(
    adminUserId: string,
    courseId: string,
    patch: {
      name?: string;
      surface?: string;
      notes?: string;
      status?: 'pending' | 'approved' | 'rejected';
    }
  ): Promise<boolean> {
    const pool = this.getPool();
    if (!pool) return false;
    if (!(await this.isAdmin(adminUserId))) {
      throw new Error('FORBIDDEN_ADMIN_ONLY');
    }
    const res = await pool.query(
      `UPDATE public.curated_courses
          SET name = COALESCE($2, name),
              surface = COALESCE($3, surface),
              notes = COALESCE($4, notes),
              status = COALESCE($5, status),
              approved_by = CASE WHEN $5 = 'approved' THEN $6 ELSE approved_by END,
              approved_at = CASE WHEN $5 = 'approved' THEN NOW() ELSE approved_at END,
              updated_at = NOW()
        WHERE id = $1;`,
      [
        courseId,
        patch.name ?? null,
        patch.surface ?? null,
        patch.notes ?? null,
        patch.status ?? null,
        adminUserId,
      ]
    );
    return (res.rowCount ?? 0) > 0;
  }

  public static async adminDeleteCourse(
    adminUserId: string,
    courseId: string
  ): Promise<boolean> {
    const pool = this.getPool();
    if (!pool) return false;
    if (!(await this.isAdmin(adminUserId))) {
      throw new Error('FORBIDDEN_ADMIN_ONLY');
    }
    const res = await pool.query('DELETE FROM public.curated_courses WHERE id = $1;', [courseId]);
    return (res.rowCount ?? 0) > 0;
  }
}
