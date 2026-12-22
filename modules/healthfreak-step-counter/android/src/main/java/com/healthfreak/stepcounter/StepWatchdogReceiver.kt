package com.healthfreak.stepcounter

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import java.util.Calendar

/**
 * OS-level AlarmManager watchdog that keeps firing even when CPU sleeps in Doze
 * (unlike Handler.postDelayed, which pauses when the screen is off).
 */
class StepWatchdogReceiver : BroadcastReceiver() {

  companion object {
    private const val REQUEST_CODE = 8845
    private const val WATCHDOG_INTERVAL_MS = 10 * 60 * 1000L // 10 minutes
    private const val ACTION_WATCHDOG_TICK = "com.healthfreak.stepcounter.ACTION_WATCHDOG_TICK"

    private fun createPendingIntent(context: Context): PendingIntent {
      val intent = Intent(context, StepWatchdogReceiver::class.java).apply {
        action = ACTION_WATCHDOG_TICK
      }
      return PendingIntent.getBroadcast(
        context,
        REQUEST_CODE,
        intent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
    }

    fun scheduleNext(context: Context) {
      try {
        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val pi = createPendingIntent(context)
        val triggerAt = SystemClock.elapsedRealtime() + WATCHDOG_INTERVAL_MS
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
          am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi)
        } else {
          am.set(AlarmManager.ELAPSED_REALTIME_WAKEUP, triggerAt, pi)
        }
      } catch (_: Exception) {}
    }

    fun cancel(context: Context) {
      try {
        val am = context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        am.cancel(createPendingIntent(context))
      } catch (_: Exception) {}
    }
  }

  override fun onReceive(context: Context?, intent: Intent?) {
    val ctx = context?.applicationContext ?: return
    if (!StepStorage.isBackgroundTrackingEnabled(ctx)) {
      cancel(ctx)
      return
    }

    scheduleNext(ctx)
    StepJobScheduler.schedulePeriodicSync(ctx)

    val pendingResult = goAsync()
    val pm = ctx.getSystemService(Context.POWER_SERVICE) as? PowerManager
    val wakeLock = try {
      pm?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "HealthFreak:StepWatchdogWake")?.apply {
        setReferenceCounted(false)
        acquire(5000L)
      }
    } catch (_: Exception) {
      null
    }

    try {
      if (!StepTrackingService.isRunning) {
        StepTrackingService.startFromBackground(ctx)
      }
      StepTrackingService.syncHardwareSensor(ctx) { steps ->
        try {
          val idleStats = StepStorage.refreshIdleStats(ctx)
          if (pm?.isInteractive == true) {
            StepStorage.onPhoneInteractiveTick(ctx)
          }
          val hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
          if (!idleStats.isSleeping && hour in 8..21 && idleStats.currentIdleMinutes >= 120L) {
            if (StepStorage.shouldSendIdleReminder(ctx, System.currentTimeMillis())) {
              StepTrackingService.sendIdleReminderStatic(ctx, idleStats.currentIdleMinutes)
            }
          }
          HealthfreakStepCounterModule.notifyStepUpdate(steps, idleStats)
        } catch (_: Exception) {} finally {
          try {
            if (wakeLock?.isHeld == true) wakeLock.release()
          } catch (_: Exception) {}
          pendingResult.finish()
        }
      }
    } catch (_: Exception) {
      try {
        if (wakeLock?.isHeld == true) wakeLock.release()
      } catch (_: Exception) {}
      pendingResult.finish()
    }
  }
}
