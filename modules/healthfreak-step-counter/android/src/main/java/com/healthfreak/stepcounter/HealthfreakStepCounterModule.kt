package com.healthfreak.stepcounter

import android.content.Context
import android.content.Intent
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.atomic.AtomicBoolean

class HealthfreakStepCounterModule : Module() {

  companion object {
    private var instance: HealthfreakStepCounterModule? = null

    fun notifyStepUpdate(steps: Long, idleStats: StepStorage.IdleStats? = null) {
      try {
        val payload = mutableMapOf<String, Any>(
          "steps" to steps.toDouble()
        )
        if (idleStats != null) {
          payload["idleMinutesToday"] = idleStats.idleMinutesToday.toDouble()
          payload["currentIdleMinutes"] = idleStats.currentIdleMinutes.toDouble()
          payload["longestIdleMinutes"] = idleStats.longestIdleMinutes.toDouble()
          payload["lastMovementTimeMs"] = idleStats.lastMovementTimeMs.toDouble()
        }
        instance?.sendEvent("onStepCountChange", payload)
      } catch (e: Exception) {}
    }
  }

  override fun definition() = ModuleDefinition {
    Name("HealthfreakStepCounter")

    Events("onStepCountChange")

    OnCreate {
      instance = this@HealthfreakStepCounterModule
    }

    OnDestroy {
      if (instance == this@HealthfreakStepCounterModule) {
        instance = null
      }
    }

    AsyncFunction("isSensorAvailable") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      val sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
      val sensor = StepTrackingService.getCanonicalStepSensor(sensorManager)
      return@AsyncFunction sensor != null
    }

    AsyncFunction("getTodaySteps") { promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.resolve(0.0)
        return@AsyncFunction
      }

      // Synchronize hardware sensor reading directly from sensor hub
      StepTrackingService.syncHardwareSensor(context) { steps ->
        promise.resolve(steps.toDouble())
      }
    }

    AsyncFunction("startBackgroundService") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      StepStorage.setBackgroundTrackingEnabled(context, true)
      StepJobScheduler.schedulePeriodicSync(context)
      StepWatchdogReceiver.scheduleNext(context)
      val started = StepTrackingService.start(context)
      return@AsyncFunction started || StepTrackingService.isRunning
    }

    AsyncFunction("stopBackgroundService") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      StepStorage.setBackgroundTrackingEnabled(context, false)
      StepWatchdogReceiver.cancel(context)
      StepTrackingService.stop(context)
      return@AsyncFunction true
    }

    AsyncFunction("isBackgroundServiceRunning") {
      return@AsyncFunction StepTrackingService.isRunning
    }

    AsyncFunction("setDailyStepGoal") { goal: Int ->
      val context = appContext.reactContext ?: return@AsyncFunction
      StepStorage.setStepGoal(context, goal)
    }

    AsyncFunction("getIdleStats") {
      val context = appContext.reactContext ?: return@AsyncFunction mapOf(
        "idleMinutesToday" to 0.0,
        "currentIdleMinutes" to 0.0,
        "longestIdleMinutes" to 0.0,
        "lastMovementTimeMs" to 0.0
      )
      val stats = StepStorage.refreshIdleStats(context)
      return@AsyncFunction mapOf(
        "idleMinutesToday" to stats.idleMinutesToday.toDouble(),
        "currentIdleMinutes" to stats.currentIdleMinutes.toDouble(),
        "longestIdleMinutes" to stats.longestIdleMinutes.toDouble(),
        "lastMovementTimeMs" to stats.lastMovementTimeMs.toDouble()
      )
    }

    AsyncFunction("setSleepingState") { isSleeping: Boolean ->
      val context = appContext.reactContext ?: return@AsyncFunction
      StepStorage.setSleepingState(context, isSleeping)
    }

    AsyncFunction("getDetectedNightSleep") {
      val context = appContext.reactContext ?: return@AsyncFunction null
      val detected = StepStorage.getDetectedNightSleep(context) ?: return@AsyncFunction null
      return@AsyncFunction mapOf(
        "bedtimeMs" to detected.bedtimeMs.toDouble(),
        "wakeTimeMs" to detected.wakeTimeMs.toDouble(),
        "durationMinutes" to detected.durationMinutes.toDouble()
      )
    }

    AsyncFunction("clearDetectedNightSleep") { dismissToday: Boolean ->
      val context = appContext.reactContext
      if (context != null) {
        StepStorage.clearDetectedNightSleep(context, dismissToday)
      }
      return@AsyncFunction null
    }

    AsyncFunction("markPhoneActiveNow") {
      val context = appContext.reactContext
      if (context != null) {
        StepStorage.onUserUnlockedOrActive(context)
      }
      return@AsyncFunction null
    }

    AsyncFunction("isBatteryOptimizationIgnored") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return@AsyncFunction true
      val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return@AsyncFunction false
      return@AsyncFunction pm.isIgnoringBatteryOptimizations(context.packageName)
    }

    AsyncFunction("requestIgnoreBatteryOptimization") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return@AsyncFunction true
      val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
      if (pm != null && pm.isIgnoringBatteryOptimizations(context.packageName)) {
        return@AsyncFunction true
      }
      return@AsyncFunction try {
        val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
          data = Uri.parse("package:${context.packageName}")
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        val activity = appContext.currentActivity
        if (activity != null) {
          activity.startActivity(intent)
        } else {
          context.startActivity(intent)
        }
        true
      } catch (e: Exception) {
        try {
          val fallback = Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }
          context.startActivity(fallback)
          true
        } catch (ignored: Exception) {
          false
        }
      }
    }

    AsyncFunction("resetTodaySteps") { promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.resolve(null)
        return@AsyncFunction
      }

      val sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
      val stepSensor = StepTrackingService.getCanonicalStepSensor(sensorManager)

      if (sensorManager == null || stepSensor == null) {
        StepStorage.resetTodaySteps(context, StepStorage.getLastRawReading(context))
        promise.resolve(null)
        return@AsyncFunction
      }

      val resolved = AtomicBoolean(false)
      val listener = object : SensorEventListener {
        override fun onSensorChanged(event: SensorEvent?) {
          if (event != null && event.values.isNotEmpty()) {
            if (resolved.compareAndSet(false, true)) {
              try {
                sensorManager.unregisterListener(this)
              } catch (e: Exception) {}
              val raw = event.values[0].toLong()
              StepStorage.resetTodaySteps(context, raw)
              promise.resolve(null)
            }
          }
        }

        override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
      }

      val registered = sensorManager.registerListener(
        listener,
        stepSensor,
        SensorManager.SENSOR_DELAY_FASTEST
      )

      if (!registered) {
        StepStorage.resetTodaySteps(context, StepStorage.getLastRawReading(context))
        promise.resolve(null)
      } else {
        Handler(Looper.getMainLooper()).postDelayed({
          if (resolved.compareAndSet(false, true)) {
            try {
              sensorManager.unregisterListener(listener)
            } catch (e: Exception) {}
            StepStorage.resetTodaySteps(context, StepStorage.getLastRawReading(context))
            promise.resolve(null)
          }
        }, 1000)
      }
    }
  }
}
