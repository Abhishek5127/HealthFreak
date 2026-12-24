package com.healthfreak.stepcounter

import android.app.job.JobParameters
import android.app.job.JobService

/**
 * JobService invoked periodically or on recovery by Android JobScheduler.
 * Ensures the persistent step counting service stays active and syncs
 * any hardware sensor readings that accumulated while the app was closed.
 */
class StepSyncJobService : JobService() {

  override fun onStartJob(params: JobParameters?): Boolean {
    val context = applicationContext

    if (!StepStorage.isBackgroundTrackingEnabled(context)) {
      jobFinished(params, false)
      return false
    }

    StepWatchdogReceiver.scheduleNext(context)

    // Revive foreground service if permitted by OS / battery exemption
    if (!StepTrackingService.isRunning) {
      StepTrackingService.startFromBackground(context)
    }

    // Flush, sync hardware steps, and refresh idle hours in Doze/background
    StepTrackingService.syncHardwareSensor(context) { _steps ->
      StepStorage.refreshIdleStats(context)
      jobFinished(params, false)
    }

    // Return true since syncHardwareSensor runs asynchronously
    return true
  }

  override fun onStopJob(params: JobParameters?): Boolean {
    // Return true to reschedule if job was preempted by OS
    return true
  }
}
