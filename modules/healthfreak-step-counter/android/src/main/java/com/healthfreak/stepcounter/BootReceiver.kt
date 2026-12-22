package com.healthfreak.stepcounter

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context?, intent: Intent?) {
    if (context == null || intent == null) return

    val action = intent.action
    if (action == Intent.ACTION_BOOT_COMPLETED ||
        action == Intent.ACTION_MY_PACKAGE_REPLACED ||
        action == "android.intent.action.QUICKBOOT_POWERON" ||
        action == Intent.ACTION_TIME_CHANGED ||
        action == Intent.ACTION_TIMEZONE_CHANGED ||
        action == Intent.ACTION_DATE_CHANGED) {
      if (StepStorage.isBackgroundTrackingEnabled(context)) {
        StepJobScheduler.schedulePeriodicSync(context)
        StepWatchdogReceiver.scheduleNext(context)
        StepTrackingService.startFromBackground(context)
        StepTrackingService.syncHardwareSensor(context)
      }
    }
  }
}
