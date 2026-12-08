package com.healthfreak.stepcounter

import android.content.Context
import android.content.SharedPreferences
import android.os.SystemClock
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import kotlin.math.abs

object StepStorage {
  private const val PREFS_NAME = "healthfreak_steps_prefs"
  private const val KEY_SCHEMA_VERSION = "schema_version"
  private const val CURRENT_SCHEMA_VERSION = 2
  private const val KEY_TODAY_DATE = "today_date"
  private const val KEY_TODAY_BASELINE_RAW = "today_baseline_raw"
  private const val KEY_LAST_RAW_READING = "last_raw_reading"
  private const val KEY_LAST_READING_TIME_MS = "last_reading_time_ms"
  private const val KEY_LAST_BOOT_TIME_MS = "last_boot_time_ms"
  private const val KEY_REBOOT_OFFSET = "reboot_offset"
  private const val KEY_TODAY_STEPS = "today_steps"
  private const val KEY_STEP_GOAL = "step_goal"
  private const val KEY_BG_ENABLED = "bg_tracking_enabled"
  private const val PREFIX_HISTORY = "history_"

  // Max physical human cadence headroom (steps per second)
  private const val MAX_PLAUSIBLE_STEPS_PER_SEC = 10L
  private const val MAX_SINGLE_BURST_STEPS = 12000L

  private val dateFormat = SimpleDateFormat("yyyy-MM-dd", Locale.US)

  fun getPreferences(context: Context): SharedPreferences {
    return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
  }

  fun getTodayDate(): String {
    return dateFormat.format(Date())
  }

  private fun getStartOfTodayMs(): Long {
    val cal = Calendar.getInstance()
    cal.set(Calendar.HOUR_OF_DAY, 0)
    cal.set(Calendar.MINUTE, 0)
    cal.set(Calendar.SECOND, 0)
    cal.set(Calendar.MILLISECOND, 0)
    return cal.timeInMillis
  }

  private fun getCalendarDayDiff(fromDateStr: String, toDateStr: String): Long {
    return try {
      val from = dateFormat.parse(fromDateStr) ?: return -1L
      val to = dateFormat.parse(toDateStr) ?: return -1L
      val diffMs = to.time - from.time
      Math.round(diffMs / 86_400_000.0)
    } catch (e: Exception) {
      -1L
    }
  }

  /**
   * One-time migration from v1 prefs where baselineRaw=0 or jitter corruption could leave bad state.
   */
  private fun ensureSchemaMigrated(prefs: SharedPreferences, currentRaw: Long, bootTimeMs: Long, nowMs: Long) {
    val ver = prefs.getInt(KEY_SCHEMA_VERSION, 1)
    if (ver >= CURRENT_SCHEMA_VERSION) return

    val todayStr = getTodayDate()
    val storedDate = prefs.getString(KEY_TODAY_DATE, null)
    val storedSteps = prefs.getLong(KEY_TODAY_STEPS, 0L)

    if (storedDate == todayStr && storedSteps in 0L..50000L) {
      // Preserve today's count cleanly by re-anchoring baseline to currentRaw via rebootOffset
      prefs.edit()
        .putInt(KEY_SCHEMA_VERSION, CURRENT_SCHEMA_VERSION)
        .putLong(KEY_TODAY_BASELINE_RAW, currentRaw)
        .putLong(KEY_LAST_RAW_READING, currentRaw)
        .putLong(KEY_REBOOT_OFFSET, storedSteps)
        .putLong(KEY_LAST_READING_TIME_MS, nowMs)
        .putLong(KEY_LAST_BOOT_TIME_MS, bootTimeMs)
        .apply()
    } else {
      prefs.edit()
        .putInt(KEY_SCHEMA_VERSION, CURRENT_SCHEMA_VERSION)
        .putString(KEY_TODAY_DATE, todayStr)
        .putLong(KEY_TODAY_BASELINE_RAW, currentRaw)
        .putLong(KEY_LAST_RAW_READING, currentRaw)
        .putLong(KEY_REBOOT_OFFSET, 0L)
        .putLong(KEY_TODAY_STEPS, 0L)
        .putLong(KEY_LAST_READING_TIME_MS, nowMs)
        .putLong(KEY_LAST_BOOT_TIME_MS, bootTimeMs)
        .apply()
    }
  }

  /**
   * Processes a raw sensor reading from Sensor.TYPE_STEP_COUNTER.
   * Guards against:
   * 1. Sensor jitter / out-of-order lower readings falsely resetting baselineRaw to 0
   * 2. Multi-day gaps or stale pre-reboot counters dumping lifetime boot steps into today
   * 3. resetTodaySteps before first sensor event (baselineRaw = -1L sentinel)
   * 4. Impossible burst spikes (physically implausible steps/sec)
   */
  @Synchronized
  fun onRawSensorReading(context: Context, rawSteps: Long): Long {
    if (rawSteps < 0L) {
      return getTodaySteps(context)
    }

    val prefs = getPreferences(context)
    val nowMs = System.currentTimeMillis()
    val uptimeMs = SystemClock.elapsedRealtime()
    val currentBootTimeMs = nowMs - uptimeMs

    ensureSchemaMigrated(prefs, rawSteps, currentBootTimeMs, nowMs)

    val todayStr = getTodayDate()
    val storedDate = prefs.getString(KEY_TODAY_DATE, null)
    var baselineRaw = prefs.getLong(KEY_TODAY_BASELINE_RAW, -1L)
    var lastRaw = prefs.getLong(KEY_LAST_RAW_READING, -1L)
    val lastReadingTimeMs = prefs.getLong(KEY_LAST_READING_TIME_MS, 0L)
    val lastBootTimeMs = prefs.getLong(KEY_LAST_BOOT_TIME_MS, 0L)
    var rebootOffset = prefs.getLong(KEY_REBOOT_OFFSET, 0L)
    val storedSteps = prefs.getLong(KEY_TODAY_STEPS, 0L)

    // True OS reboot check: device boot epoch shifted by > 60 seconds
    val didReboot = lastBootTimeMs > 0L && abs(currentBootTimeMs - lastBootTimeMs) > 60_000L

    // First initialization ever
    if (storedDate == null) {
      prefs.edit()
        .putString(KEY_TODAY_DATE, todayStr)
        .putLong(KEY_TODAY_BASELINE_RAW, rawSteps)
        .putLong(KEY_LAST_RAW_READING, rawSteps)
        .putLong(KEY_LAST_READING_TIME_MS, nowMs)
        .putLong(KEY_LAST_BOOT_TIME_MS, currentBootTimeMs)
        .putLong(KEY_REBOOT_OFFSET, 0L)
        .putLong(KEY_TODAY_STEPS, 0L)
        .apply()
      return 0L
    }

    // Midnight or multi-day rollover
    if (storedDate != todayStr) {
      if (storedSteps > 0L) {
        prefs.edit().putLong(PREFIX_HISTORY + storedDate, storedSteps).apply()
      }

      val dayDiff = getCalendarDayDiff(storedDate, todayStr)
      val todayStartMs = getStartOfTodayMs()
      val isConsecutiveYesterday = (dayDiff == 1L)
      val counterReset = (lastRaw > 0L && rawSteps < lastRaw)
      val maxBootPlausibleToday = ((nowMs - todayStartMs).coerceAtLeast(0L) / 1000L) * MAX_PLAUSIBLE_STEPS_PER_SEC + 100L

      var morningSteps = 0L
      if (isConsecutiveYesterday && didReboot && counterReset && currentBootTimeMs >= todayStartMs && rawSteps <= maxBootPlausibleToday) {
        // Genuine reboot occurred after today's midnight; rawSteps reflects steps walked since boot today
        baselineRaw = 0L
        morningSteps = rawSteps
      } else if (isConsecutiveYesterday && !counterReset && lastRaw > 0L && lastReadingTimeMs >= (todayStartMs - 3 * 3_600_000L)) {
        // Consecutive day rollover with active late-evening tracking: credit genuine midnight-to-morning steps
        val candidate = rawSteps - lastRaw
        val dtSec = ((nowMs - lastReadingTimeMs).coerceAtLeast(1000L)) / 1000L
        if (candidate in 0L..MAX_SINGLE_BURST_STEPS && candidate <= dtSec * MAX_PLAUSIBLE_STEPS_PER_SEC + 100L) {
          baselineRaw = lastRaw
          morningSteps = candidate
        } else {
          baselineRaw = rawSteps
          morningSteps = 0L
        }
      } else {
        // Missed >=1 day or stale reading: never dump past days' / pre-boot cumulative steps into today
        baselineRaw = rawSteps
        morningSteps = 0L
      }

      prefs.edit()
        .putString(KEY_TODAY_DATE, todayStr)
        .putLong(KEY_TODAY_BASELINE_RAW, baselineRaw)
        .putLong(KEY_LAST_RAW_READING, rawSteps)
        .putLong(KEY_LAST_READING_TIME_MS, nowMs)
        .putLong(KEY_LAST_BOOT_TIME_MS, currentBootTimeMs)
        .putLong(KEY_REBOOT_OFFSET, 0L)
        .putLong(KEY_TODAY_STEPS, morningSteps)
        .apply()

      return morningSteps
    }

    // Same calendar day:
    // If baseline was uninitialized (e.g. after resetTodaySteps before sensor fired), anchor now cleanly
    if (baselineRaw < 0L || lastRaw < 0L) {
      prefs.edit()
        .putLong(KEY_TODAY_BASELINE_RAW, rawSteps)
        .putLong(KEY_LAST_RAW_READING, rawSteps)
        .putLong(KEY_LAST_READING_TIME_MS, nowMs)
        .putLong(KEY_LAST_BOOT_TIME_MS, currentBootTimeMs)
        .putLong(KEY_REBOOT_OFFSET, storedSteps)
        .apply()
      return storedSteps
    }

    // Handle rawSteps < lastRaw on the SAME day:
    if (rawSteps < lastRaw) {
      val maxBootPlausible = (uptimeMs / 1000L) * MAX_PLAUSIBLE_STEPS_PER_SEC + 100L
      if (didReboot && rawSteps <= maxBootPlausible) {
        // Real same-day OS reboot confirmed: preserve storedSteps and track new post-boot steps from 0
        rebootOffset = storedSteps
        baselineRaw = 0L
      } else if (didReboot) {
        // Device rebooted, but counter reading looks un-reset/stale -> anchor safely without adding fake steps
        rebootOffset = storedSteps
        baselineRaw = rawSteps
      } else {
        // NO reboot occurred -> sensor jitter or stale cached event below lastRaw.
        // CRITICAL: Never wipe baselineRaw to 0L! Ignore backward jitter and keep storedSteps.
        prefs.edit()
          .putLong(KEY_LAST_BOOT_TIME_MS, currentBootTimeMs)
          .apply()
        return storedSteps
      }
    } else {
      // Normal forward progression: guard against sudden impossible hardware counter jumps
      val stepDelta = rawSteps - lastRaw
      if (stepDelta > 0L && lastReadingTimeMs > 0L) {
        val dtSec = ((nowMs - lastReadingTimeMs).coerceAtLeast(1000L)) / 1000L
        val isShortGapExplosion = dtSec <= 300L && stepDelta > (dtSec * MAX_PLAUSIBLE_STEPS_PER_SEC + 150L)
        val isMassiveSuddenJump = stepDelta > MAX_SINGLE_BURST_STEPS && dtSec < 1800L
        if (isShortGapExplosion || isMassiveSuddenJump) {
          // Hardware glitch jumped thousands of steps -> absorb into baseline so real steps still track cleanly
          baselineRaw += stepDelta
        }
      }
    }

    val delta = if (rawSteps >= baselineRaw) (rawSteps - baselineRaw) else 0L
    // Strictly monotonic: steps for the same calendar date can never decrease
    val computedSteps = maxOf(storedSteps, delta + rebootOffset)

    prefs.edit()
      .putLong(KEY_TODAY_BASELINE_RAW, baselineRaw)
      .putLong(KEY_LAST_RAW_READING, rawSteps)
      .putLong(KEY_LAST_READING_TIME_MS, nowMs)
      .putLong(KEY_LAST_BOOT_TIME_MS, currentBootTimeMs)
      .putLong(KEY_REBOOT_OFFSET, rebootOffset)
      .putLong(KEY_TODAY_STEPS, computedSteps)
      .apply()

    return computedSteps
  }

  fun getTodaySteps(context: Context): Long {
    val prefs = getPreferences(context)
    val todayStr = getTodayDate()
    val storedDate = prefs.getString(KEY_TODAY_DATE, null)
    if (storedDate != todayStr) {
      return 0L
    }
    return prefs.getLong(KEY_TODAY_STEPS, 0L)
  }

  fun getHistoricalSteps(context: Context, date: String): Long {
    return getPreferences(context).getLong(PREFIX_HISTORY + date, 0L)
  }

  fun getLastRawReading(context: Context): Long {
    return getPreferences(context).getLong(KEY_LAST_RAW_READING, 0L)
  }

  fun getStepGoal(context: Context): Int {
    return getPreferences(context).getInt(KEY_STEP_GOAL, 10000)
  }

  fun setStepGoal(context: Context, goal: Int) {
    getPreferences(context).edit().putInt(KEY_STEP_GOAL, goal).apply()
  }

  fun isBackgroundTrackingEnabled(context: Context): Boolean {
    // Default to true so steps count 24/7 in background out of the box
    return getPreferences(context).getBoolean(KEY_BG_ENABLED, true)
  }

  fun setBackgroundTrackingEnabled(context: Context, enabled: Boolean) {
    getPreferences(context).edit().putBoolean(KEY_BG_ENABLED, enabled).apply()
  }

  @Synchronized
  fun resetTodaySteps(context: Context, currentRaw: Long) {
    val prefs = getPreferences(context)
    val todayStr = getTodayDate()
    val nowMs = System.currentTimeMillis()
    val currentBootTimeMs = nowMs - SystemClock.elapsedRealtime()
    // CRITICAL: If currentRaw is <= 0 (unknown), store -1L sentinel so next reading anchors instead of counting lifetime steps!
    val safeBaseline = if (currentRaw > 0L) currentRaw else -1L
    prefs.edit()
      .putInt(KEY_SCHEMA_VERSION, CURRENT_SCHEMA_VERSION)
      .putString(KEY_TODAY_DATE, todayStr)
      .putLong(KEY_TODAY_BASELINE_RAW, safeBaseline)
      .putLong(KEY_LAST_RAW_READING, safeBaseline)
      .putLong(KEY_LAST_READING_TIME_MS, nowMs)
      .putLong(KEY_LAST_BOOT_TIME_MS, currentBootTimeMs)
      .putLong(KEY_REBOOT_OFFSET, 0L)
      .putLong(KEY_TODAY_STEPS, 0L)
      .apply()
  }
}
