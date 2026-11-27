package com.healthfreak.stepcounter

import android.app.job.JobInfo
import android.app.job.JobScheduler
import android.content.ComponentName
import android.content.Context
import android.os.Build

object StepJobScheduler {
  private const val PERIODIC_JOB_ID = 8842
  private const val RECOVERY_JOB_ID = 8843

  /**
   * Schedules a periodic JobScheduler task (15 minutes) that acts as an OS-level
   * watchdog to revive step tracking and sync hardware sensor readings even if the app
   * was swiped away, killed by OEM battery management, or asleep in Doze mode.
   */
  fun schedulePeriodicSync(context: Context) {
    try {
      val jobScheduler = context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as? JobScheduler
        ?: return
      val component = ComponentName(context, StepSyncJobService::class.java)

      val builder = JobInfo.Builder(PERIODIC_JOB_ID, component)
        .setPeriodic(15 * 60 * 1000L) // 15-minute minimum interval in Android JobScheduler
        .setPersisted(true) // Survives device reboots (requires RECEIVE_BOOT_COMPLETED)

      jobScheduler.schedule(builder.build())
    } catch (_: Exception) {}
  }

  /**
   * Schedules an immediate one-off recovery job when onTaskRemoved fires.
   * Unlike AlarmManager PendingIntent.getService (which throws ForegroundServiceStartNotAllowedException
   * on Android 12+), JobScheduler is an authorized system service that can safely revive tracking.
   */
  fun scheduleImmediateRecovery(context: Context) {
    try {
      val jobScheduler = context.getSystemService(Context.JOB_SCHEDULER_SERVICE) as? JobScheduler
        ?: return
      val component = ComponentName(context, StepSyncJobService::class.java)

      val builder = JobInfo.Builder(RECOVERY_JOB_ID, component)
        .setMinimumLatency(1000L) // Execute in 1 second
        .setOverrideDeadline(3000L) // Must run within 3 seconds

      jobScheduler.schedule(builder.build())
    } catch (_: Exception) {}
  }
}
