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
  private const val KEY_LAST_MOVEMENT_TIME_MS = "last_movement_time_ms"
  private const val KEY_IDLE_CREDITED_UP_TO_MS = "idle_credited_up_to_ms"
  private const val KEY_TODAY_IDLE_MINUTES = "today_idle_minutes"
  private const val KEY_LONGEST_IDLE_MINUTES = "longest_idle_minutes"
  private const val KEY_LAST_IDLE_REMINDER_MS = "last_idle_reminder_ms"
  private const val KEY_IS_SLEEPING = "is_sleeping_now"
  private const val KEY_SCREEN_OFF_ANCHOR_MS = "night_screen_off_anchor_ms"
  private const val KEY_LAST_USER_ACTIVE_MS = "night_last_user_active_ms"
  private const val KEY_NIGHT_STEPS_SINCE_ANCHOR = "night_steps_since_anchor"
  private const val KEY_DETECTED_SLEEP_START_MS = "detected_sleep_start_ms"
  private const val KEY_DETECTED_SLEEP_END_MS = "detected_sleep_end_ms"
  private const val KEY_DETECTED_SLEEP_DATE = "detected_sleep_date"
  private const val KEY_SLEEP_DISMISSED_DATE = "sleep_dismissed_date"
  private const val PREFIX_HISTORY = "history_"

  // Max physical human cadence headroom (steps per second)
  private const val MAX_PLAUSIBLE_STEPS_PER_SEC = 10L
  private const val MAX_SINGLE_BURST_STEPS = 12000L
  private const val IDLE_THRESHOLD_MINUTES = 10L
  private const val MIN_SLEEP_MINUTES = 210L // 3.5 hours
  private const val MAX_SLEEP_MINUTES = 840L // 14 hours
  private const val NIGHT_STEP_TOLERANCE_ASLEEP = 50L
  private const val MORNING_WAKE_STEP_THRESHOLD = 15L

  data class IdleStats(
    val idleMinutesToday: Long,
    val currentIdleMinutes: Long,
    val longestIdleMinutes: Long,
    val lastMovementTimeMs: Long,
    val isSleeping: Boolean
  )

  data class DetectedNightSleep(
    val bedtimeMs: Long,
    val wakeTimeMs: Long,
    val durationMinutes: Long
  )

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
        .putLong(KEY_LAST_MOVEMENT_TIME_MS, nowMs)
        .putLong(KEY_IDLE_CREDITED_UP_TO_MS, nowMs)
        .putLong(KEY_TODAY_IDLE_MINUTES, 0L)
        .putLong(KEY_LONGEST_IDLE_MINUTES, 0L)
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
      } else if (isConsecutiveYesterday && !counterReset && lastRaw > 0L && lastReadingTimeMs >= (todayStartMs - 6 * 3_600_000L)) {
        // Consecutive day rollover with active evening/overnight tracking: credit genuine midnight-to-morning steps
        val candidate = rawSteps - lastRaw
        val dtSinceMidnightSec = ((nowMs - todayStartMs).coerceAtLeast(1000L)) / 1000L
        if (candidate in 0L..MAX_SINGLE_BURST_STEPS && candidate <= dtSinceMidnightSec * MAX_PLAUSIBLE_STEPS_PER_SEC + 200L) {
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
        .putLong(KEY_LAST_MOVEMENT_TIME_MS, nowMs)
        .putLong(KEY_IDLE_CREDITED_UP_TO_MS, nowMs)
        .putLong(KEY_TODAY_IDLE_MINUTES, 0L)
        .putLong(KEY_LONGEST_IDLE_MINUTES, 0L)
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

    val editor = prefs.edit()
      .putLong(KEY_TODAY_BASELINE_RAW, baselineRaw)
      .putLong(KEY_LAST_RAW_READING, rawSteps)
      .putLong(KEY_LAST_READING_TIME_MS, nowMs)
      .putLong(KEY_LAST_BOOT_TIME_MS, currentBootTimeMs)
      .putLong(KEY_REBOOT_OFFSET, rebootOffset)
      .putLong(KEY_TODAY_STEPS, computedSteps)

    if (computedSteps > storedSteps) {
      val stepGain = computedSteps - storedSteps
      // User genuinely moved: finalize any preceding sedentary stretch then reset idle clock
      updateIdleStretchLocked(prefs, nowMs, resetMovementTimestamp = true, sharedEditor = editor)
      trackMovementAgainstNightAnchorLocked(prefs, nowMs, stepGain, editor)
    }
    editor.apply()

    return computedSteps
  }

  private fun updateIdleStretchLocked(
    prefs: SharedPreferences,
    nowMs: Long,
    resetMovementTimestamp: Boolean,
    sharedEditor: SharedPreferences.Editor? = null
  ): IdleStats {
    val todayStr = getTodayDate()
    val storedDate = prefs.getString(KEY_TODAY_DATE, null)
    val todayStartMs = getStartOfTodayMs()
    val isSleeping = prefs.getBoolean(KEY_IS_SLEEPING, false)
    val editor = sharedEditor ?: prefs.edit()

    if (storedDate != null && storedDate != todayStr) {
      // Archive yesterday's step total safely before resetting today's date, and re-anchor baselineRaw = lastRaw
      // so tomorrow's first step reading computes delta accurately instead of inheriting yesterday's baseline!
      val prevSteps = prefs.getLong(KEY_TODAY_STEPS, 0L)
      if (prevSteps > 0L) {
        editor.putLong(PREFIX_HISTORY + storedDate, prevSteps)
      }
      val lastRaw = prefs.getLong(KEY_LAST_RAW_READING, -1L)
      editor
        .putString(KEY_TODAY_DATE, todayStr)
        .putLong(KEY_TODAY_BASELINE_RAW, lastRaw)
        .putLong(KEY_REBOOT_OFFSET, 0L)
        .putLong(KEY_LAST_READING_TIME_MS, nowMs)
        .putLong(KEY_TODAY_STEPS, 0L)
        .putLong(KEY_TODAY_IDLE_MINUTES, 0L)
        .putLong(KEY_LONGEST_IDLE_MINUTES, 0L)
        .putLong(KEY_LAST_MOVEMENT_TIME_MS, nowMs)
        .putLong(KEY_IDLE_CREDITED_UP_TO_MS, nowMs)
      if (sharedEditor == null) editor.apply()
      return IdleStats(0L, 0L, 0L, nowMs, isSleeping)
    }

    var lastMoveMs = prefs.getLong(KEY_LAST_MOVEMENT_TIME_MS, 0L)
    if (lastMoveMs <= 0L) {
      lastMoveMs = nowMs
      editor.putLong(KEY_LAST_MOVEMENT_TIME_MS, lastMoveMs)
    }

    var creditedUpToMs = prefs.getLong(KEY_IDLE_CREDITED_UP_TO_MS, lastMoveMs)
    var todayIdleMin = prefs.getLong(KEY_TODAY_IDLE_MINUTES, 0L)
    var longestIdleMin = prefs.getLong(KEY_LONGEST_IDLE_MINUTES, 0L)

    if (isSleeping) {
      // Sleep hours are tracked separately by SleepService, not counted as sedentary idle hours
      lastMoveMs = nowMs
      creditedUpToMs = nowMs
      editor
        .putLong(KEY_LAST_MOVEMENT_TIME_MS, lastMoveMs)
        .putLong(KEY_IDLE_CREDITED_UP_TO_MS, creditedUpToMs)
      if (sharedEditor == null) editor.apply()
      return IdleStats(todayIdleMin, 0L, longestIdleMin, lastMoveMs, true)
    }

    val inactiveStartMs = maxOf(lastMoveMs, todayStartMs)
    val currentIdleMin = ((nowMs - inactiveStartMs).coerceAtLeast(0L)) / 60_000L

    if (currentIdleMin >= IDLE_THRESHOLD_MINUTES) {
      val creditFromMs = maxOf(inactiveStartMs, creditedUpToMs)
      val newIdleMin = ((nowMs - creditFromMs).coerceAtLeast(0L)) / 60_000L
      if (newIdleMin > 0L) {
        todayIdleMin = (todayIdleMin + newIdleMin).coerceAtMost(1440L)
        creditedUpToMs = nowMs
      }
      if (currentIdleMin > longestIdleMin) {
        longestIdleMin = currentIdleMin
      }
      editor
        .putLong(KEY_TODAY_IDLE_MINUTES, todayIdleMin)
        .putLong(KEY_LONGEST_IDLE_MINUTES, longestIdleMin)
        .putLong(KEY_IDLE_CREDITED_UP_TO_MS, creditedUpToMs)
    }

    if (resetMovementTimestamp) {
      lastMoveMs = nowMs
      creditedUpToMs = nowMs
      editor
        .putLong(KEY_LAST_MOVEMENT_TIME_MS, nowMs)
        .putLong(KEY_IDLE_CREDITED_UP_TO_MS, nowMs)
    }

    if (sharedEditor == null) {
      editor.apply()
    }

    return IdleStats(
      idleMinutesToday = todayIdleMin,
      currentIdleMinutes = if (resetMovementTimestamp) 0L else currentIdleMin,
      longestIdleMinutes = longestIdleMin,
      lastMovementTimeMs = lastMoveMs,
      isSleeping = false
    )
  }

  @Synchronized
  fun refreshIdleStats(context: Context): IdleStats {
    val prefs = getPreferences(context)
    return updateIdleStretchLocked(prefs, System.currentTimeMillis(), resetMovementTimestamp = false)
  }

  @Synchronized
  fun setSleepingState(context: Context, sleeping: Boolean) {
    val prefs = getPreferences(context)
    val nowMs = System.currentTimeMillis()
    prefs.edit()
      .putBoolean(KEY_IS_SLEEPING, sleeping)
      .putLong(KEY_LAST_MOVEMENT_TIME_MS, nowMs)
      .putLong(KEY_IDLE_CREDITED_UP_TO_MS, nowMs)
      .apply()
  }

  fun shouldSendIdleReminder(context: Context, nowMs: Long): Boolean {
    val prefs = getPreferences(context)
    val lastReminder = prefs.getLong(KEY_LAST_IDLE_REMINDER_MS, 0L)
    if (nowMs - lastReminder >= 3 * 3_600_000L) {
      prefs.edit().putLong(KEY_LAST_IDLE_REMINDER_MS, nowMs).apply()
      return true
    }
    return false
  }

  private fun getHourOfDay(ms: Long): Int {
    val cal = Calendar.getInstance()
    cal.timeInMillis = ms
    return cal.get(Calendar.HOUR_OF_DAY)
  }

  private fun isValidNightSleepWindow(bedtimeMs: Long, wakeTimeMs: Long): Boolean {
    if (bedtimeMs <= 0L || wakeTimeMs <= bedtimeMs) return false
    val durationMin = (wakeTimeMs - bedtimeMs) / 60_000L
    if (durationMin !in MIN_SLEEP_MINUTES..MAX_SLEEP_MINUTES) return false
    val bedHour = getHourOfDay(bedtimeMs)
    val wakeHour = getHourOfDay(wakeTimeMs)
    val isNightBedtime = bedHour >= 20 || bedHour <= 7
    val isMorningWake = wakeHour in 4..16
    return isNightBedtime && isMorningWake
  }

  private fun maybeFinalizeNightSleepLocked(
    prefs: SharedPreferences,
    candidateWakeMs: Long,
    editor: SharedPreferences.Editor
  ): Boolean {
    val anchorMs = prefs.getLong(KEY_SCREEN_OFF_ANCHOR_MS, 0L)
    if (anchorMs <= 0L || candidateWakeMs <= anchorMs) return false
    if (!isValidNightSleepWindow(anchorMs, candidateWakeMs)) return false

    val wakeDateStr = dateFormat.format(Date(candidateWakeMs))
    val dismissedDate = prefs.getString(KEY_SLEEP_DISMISSED_DATE, null)
    if (dismissedDate == wakeDateStr) return false

    val existingDate = prefs.getString(KEY_DETECTED_SLEEP_DATE, null)
    val existingStart = prefs.getLong(KEY_DETECTED_SLEEP_START_MS, 0L)
    val existingEnd = prefs.getLong(KEY_DETECTED_SLEEP_END_MS, 0L)
    val candidateDuration = candidateWakeMs - anchorMs
    val existingDuration = if (existingDate == wakeDateStr && existingEnd > existingStart) {
      existingEnd - existingStart
    } else {
      0L
    }

    // Keep the main (longest) sleep stretch for this wake calendar date
    if (candidateDuration >= existingDuration) {
      editor
        .putLong(KEY_DETECTED_SLEEP_START_MS, anchorMs)
        .putLong(KEY_DETECTED_SLEEP_END_MS, candidateWakeMs)
        .putString(KEY_DETECTED_SLEEP_DATE, wakeDateStr)
    }
    return true
  }

  private fun trackMovementAgainstNightAnchorLocked(
    prefs: SharedPreferences,
    nowMs: Long,
    stepGain: Long,
    editor: SharedPreferences.Editor
  ) {
    val anchorMs = prefs.getLong(KEY_SCREEN_OFF_ANCHOR_MS, 0L)
    if (anchorMs <= 0L || nowMs <= anchorMs) return

    val totalNightSteps = prefs.getLong(KEY_NIGHT_STEPS_SINCE_ANCHOR, 0L) + stepGain
    val wakeHour = getHourOfDay(nowMs)

    if (wakeHour in 4..14 && isValidNightSleepWindow(anchorMs, nowMs)) {
      if (totalNightSteps >= MORNING_WAKE_STEP_THRESHOLD) {
        maybeFinalizeNightSleepLocked(prefs, nowMs, editor)
        // User is clearly awake and walking in the morning -> advance anchor to now
        editor
          .putLong(KEY_LAST_USER_ACTIVE_MS, nowMs)
          .putLong(KEY_SCREEN_OFF_ANCHOR_MS, nowMs)
          .putLong(KEY_NIGHT_STEPS_SINCE_ANCHOR, 0L)
        return
      }
    }

    // Only break a night anchor overnight on sustained walking (>50 steps), not a 5-step bathroom trip
    if (totalNightSteps >= NIGHT_STEP_TOLERANCE_ASLEEP) {
      editor
        .putLong(KEY_LAST_USER_ACTIVE_MS, nowMs)
        .putLong(KEY_SCREEN_OFF_ANCHOR_MS, nowMs)
        .putLong(KEY_NIGHT_STEPS_SINCE_ANCHOR, 0L)
    } else {
      editor.putLong(KEY_NIGHT_STEPS_SINCE_ANCHOR, totalNightSteps)
    }
  }

  @Synchronized
  fun onScreenOff(context: Context) {
    val prefs = getPreferences(context)
    val nowMs = System.currentTimeMillis()
    val anchorMs = prefs.getLong(KEY_SCREEN_OFF_ANCHOR_MS, 0L)
    val lastUserActiveMs = prefs.getLong(KEY_LAST_USER_ACTIVE_MS, 0L)

    // Only set/advance screen-off bedtime anchor if no anchor exists yet, OR the user actively
    // unlocked/used the phone after the previous anchor (prevents brief lockscreen notifications
    // from wiping an earlier bedtime).
    if (anchorMs <= 0L || lastUserActiveMs >= anchorMs) {
      prefs.edit()
        .putLong(KEY_SCREEN_OFF_ANCHOR_MS, nowMs)
        .putLong(KEY_NIGHT_STEPS_SINCE_ANCHOR, 0L)
        .apply()
    }
  }

  @Synchronized
  fun onUserUnlockedOrActive(context: Context) {
    val prefs = getPreferences(context)
    val nowMs = System.currentTimeMillis()
    val editor = prefs.edit()
    maybeFinalizeNightSleepLocked(prefs, nowMs, editor)
    editor
      .putLong(KEY_LAST_USER_ACTIVE_MS, nowMs)
      .putLong(KEY_SCREEN_OFF_ANCHOR_MS, nowMs)
      .putLong(KEY_NIGHT_STEPS_SINCE_ANCHOR, 0L)
      .apply()
  }

  @Synchronized
  fun onPhoneInteractiveTick(context: Context) {
    val prefs = getPreferences(context)
    val nowMs = System.currentTimeMillis()
    val lastActiveMs = prefs.getLong(KEY_LAST_USER_ACTIVE_MS, 0L)
    val anchorMs = prefs.getLong(KEY_SCREEN_OFF_ANCHOR_MS, 0L)

    // If the screen is interactively on during a 5-minute tick and user had already unlocked
    // or is actively holding an open screen session, keep pushing activity timestamp forward.
    if (lastActiveMs >= anchorMs || (anchorMs > 0L && nowMs - anchorMs >= 5 * 60_000L && isValidNightSleepWindow(anchorMs, nowMs))) {
      val editor = prefs.edit()
      maybeFinalizeNightSleepLocked(prefs, nowMs, editor)
      editor.putLong(KEY_LAST_USER_ACTIVE_MS, nowMs).apply()
    }
  }

  @Synchronized
  fun getDetectedNightSleep(context: Context): DetectedNightSleep? {
    val prefs = getPreferences(context)
    val nowMs = System.currentTimeMillis()
    val todayStr = getTodayDate()
    val dismissedDate = prefs.getString(KEY_SLEEP_DISMISSED_DATE, null)
    if (dismissedDate == todayStr) return null

    // If user opened HealthFreak directly without hitting an earlier unlock broadcast, evaluate now
    val evalEditor = prefs.edit()
    if (maybeFinalizeNightSleepLocked(prefs, nowMs, evalEditor)) {
      evalEditor
        .putLong(KEY_LAST_USER_ACTIVE_MS, nowMs)
        .putLong(KEY_SCREEN_OFF_ANCHOR_MS, nowMs)
        .putLong(KEY_NIGHT_STEPS_SINCE_ANCHOR, 0L)
        .apply()
    }

    val detectedDate = prefs.getString(KEY_DETECTED_SLEEP_DATE, null)
    if (detectedDate != todayStr) return null

    val startMs = prefs.getLong(KEY_DETECTED_SLEEP_START_MS, 0L)
    val endMs = prefs.getLong(KEY_DETECTED_SLEEP_END_MS, 0L)
    if (!isValidNightSleepWindow(startMs, endMs)) return null

    return DetectedNightSleep(
      bedtimeMs = startMs,
      wakeTimeMs = endMs,
      durationMinutes = (endMs - startMs) / 60_000L
    )
  }

  @Synchronized
  fun clearDetectedNightSleep(context: Context, dismissToday: Boolean = true) {
    val prefs = getPreferences(context)
    val editor = prefs.edit()
      .remove(KEY_DETECTED_SLEEP_START_MS)
      .remove(KEY_DETECTED_SLEEP_END_MS)
      .remove(KEY_DETECTED_SLEEP_DATE)
    if (dismissToday) {
      editor.putString(KEY_SLEEP_DISMISSED_DATE, getTodayDate())
    }
    editor.apply()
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
