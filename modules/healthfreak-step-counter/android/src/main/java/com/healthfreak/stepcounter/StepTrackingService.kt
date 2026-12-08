package com.healthfreak.stepcounter

import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorEventListener2
import android.hardware.SensorManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import java.text.NumberFormat
import java.util.Calendar
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

class StepTrackingService : Service(), SensorEventListener {

  private var sensorManager: SensorManager? = null
  private var stepSensor: Sensor? = null
  private var notificationManager: NotificationManager? = null
  private var screenReceiverRegistered: Boolean = false
  private val screenReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
      val ctx = context ?: this@StepTrackingService
      when (intent?.action) {
        Intent.ACTION_SCREEN_OFF -> StepStorage.onScreenOff(ctx)
        Intent.ACTION_USER_PRESENT -> StepStorage.onUserUnlockedOrActive(ctx)
        Intent.ACTION_SCREEN_ON -> {
          val km = ctx.getSystemService(Context.KEYGUARD_SERVICE) as? KeyguardManager
          if (km != null && !km.isKeyguardLocked) {
            StepStorage.onUserUnlockedOrActive(ctx)
          }
        }
      }
    }
  }
  private val idleHandler = Handler(Looper.getMainLooper())
  private val idleTickRunnable = object : Runnable {
    override fun run() {
      if (!isRunning) return
      try {
        checkIdleAndBroadcast(this@StepTrackingService)
      } catch (e: Exception) {}
      idleHandler.postDelayed(this, IDLE_TICK_INTERVAL_MS)
    }
  }

  companion object {
    const val NOTIFICATION_ID = 8841
    const val IDLE_REMINDER_NOTIFICATION_ID = 8844
    const val CHANNEL_ID = "healthfreak_step_tracker_channel"
    const val REMINDER_CHANNEL_ID = "healthfreak_idle_reminder_channel"
    const val IDLE_TICK_INTERVAL_MS = 5 * 60 * 1000L // 5 minutes
    var isRunning: Boolean = false
      private set
    private var instance: StepTrackingService? = null

    fun getCanonicalStepSensor(sensorManager: SensorManager?): Sensor? {
      return sensorManager?.getDefaultSensor(Sensor.TYPE_STEP_COUNTER, true)
        ?: sensorManager?.getDefaultSensor(Sensor.TYPE_STEP_COUNTER)
    }

    fun flush() {
      try {
        instance?.let { s ->
          s.sensorManager?.flush(s)
        }
      } catch (e: Exception) {}
    }

    /**
     * Actively synchronizes hardware step counter readings on-demand.
     * Flushes the hardware sensor FIFO and invokes the callback with today's authoritative steps.
     * Works even if the background service was killed or sleeping.
     */
    fun syncHardwareSensor(context: Context, onComplete: ((Long) -> Unit)? = null) {
      val sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as? SensorManager
      val stepSensor = getCanonicalStepSensor(sensorManager)

      if (sensorManager == null || stepSensor == null) {
        onComplete?.invoke(StepStorage.getTodaySteps(context))
        return
      }

      val resolved = AtomicBoolean(false)
      val handler = Handler(Looper.getMainLooper())

      val sensorListener = object : SensorEventListener2 {
        override fun onSensorChanged(event: SensorEvent?) {
          if (event != null && event.values.isNotEmpty()) {
            val raw = event.values[0].toLong()
            val computed = StepStorage.onRawSensorReading(context, raw)
            val idleStats = StepStorage.refreshIdleStats(context)
            // Update active service notification if running
            instance?.let { s ->
              try {
                val nm = s.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                nm?.notify(NOTIFICATION_ID, s.buildNotification(computed, idleStats))
              } catch (e: Exception) {}
            }
            HealthfreakStepCounterModule.notifyStepUpdate(computed, idleStats)
            finish(computed)
          }
        }

        override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}

        override fun onFlushCompleted(sensor: Sensor?) {
          // Hardware FIFO flush completed
          finish(StepStorage.getTodaySteps(context))
        }

        private fun finish(steps: Long) {
          if (resolved.compareAndSet(false, true)) {
            try {
              sensorManager.unregisterListener(this)
            } catch (e: Exception) {}
            onComplete?.invoke(steps)
          }
        }
      }

      val registered = sensorManager.registerListener(
        sensorListener,
        stepSensor,
        SensorManager.SENSOR_DELAY_FASTEST
      )

      if (!registered) {
        if (resolved.compareAndSet(false, true)) {
          onComplete?.invoke(StepStorage.getTodaySteps(context))
        }
      } else {
        // Flush immediately to pull batched hardware sensor readings
        try {
          sensorManager.flush(sensorListener)
        } catch (e: Exception) {}

        // Fallback safety timeout (2.5 seconds)
        handler.postDelayed({
          if (resolved.compareAndSet(false, true)) {
            try {
              sensorManager.unregisterListener(sensorListener)
            } catch (e: Exception) {}
            onComplete?.invoke(StepStorage.getTodaySteps(context))
          }
        }, 2500)
      }
    }

    fun start(context: Context) {
      val intent = Intent(context, StepTrackingService::class.java)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        context.startForegroundService(intent)
      } else {
        context.startService(intent)
      }
    }

    fun stop(context: Context) {
      val intent = Intent(context, StepTrackingService::class.java)
      context.stopService(intent)
    }
  }

  override fun onCreate() {
    super.onCreate()
    instance = this
    isRunning = true
    notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
    sensorManager = getSystemService(Context.SENSOR_SERVICE) as? SensorManager
    // Prioritize canonical sensor variant consistently across tracking and resets
    stepSensor = getCanonicalStepSensor(sensorManager)

    createNotificationChannel()

    stepSensor?.let { sensor ->
      // 10-second batching latency balances CPU sleep with responsive step updates
      sensorManager?.registerListener(
        this,
        sensor,
        SensorManager.SENSOR_DELAY_NORMAL,
        10_000_000
      )
    }

    // Register screen state receiver for overnight phone-idleness sleep detection
    try {
      val filter = IntentFilter().apply {
        addAction(Intent.ACTION_SCREEN_OFF)
        addAction(Intent.ACTION_SCREEN_ON)
        addAction(Intent.ACTION_USER_PRESENT)
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        registerReceiver(screenReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
      } else {
        registerReceiver(screenReceiver, filter)
      }
      screenReceiverRegistered = true
    } catch (e: Exception) {}

    val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
    if (pm?.isInteractive == false) {
      StepStorage.onScreenOff(this)
    } else {
      StepStorage.onPhoneInteractiveTick(this)
    }

    // Schedule periodic background watchdog via JobScheduler and 5-min idle monitor
    StepJobScheduler.schedulePeriodicSync(applicationContext)
    idleHandler.removeCallbacks(idleTickRunnable)
    idleHandler.postDelayed(idleTickRunnable, IDLE_TICK_INTERVAL_MS)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val steps = StepStorage.getTodaySteps(this)
    val idleStats = StepStorage.refreshIdleStats(this)
    val notification = buildNotification(steps, idleStats)

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) { // Android 14+
      startForeground(
        NOTIFICATION_ID,
        notification,
        ServiceInfo.FOREGROUND_SERVICE_TYPE_HEALTH
      )
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }

    // If restarting after being killed by OS, immediately flush hardware sensor
    if (intent == null) {
      flush()
    }

    return START_STICKY
  }

  override fun onSensorChanged(event: SensorEvent?) {
    if (event == null || event.values.isEmpty()) return
    val rawSteps = event.values[0].toLong()
    val todaySteps = StepStorage.onRawSensorReading(this, rawSteps)
    val idleStats = StepStorage.refreshIdleStats(this)

    // Update ongoing persistent notification
    notificationManager?.notify(NOTIFICATION_ID, buildNotification(todaySteps, idleStats))

    // Notify any active module listener
    HealthfreakStepCounterModule.notifyStepUpdate(todaySteps, idleStats)
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {
    // No-op for step counter
  }

  override fun onTaskRemoved(rootIntent: Intent?) {
    super.onTaskRemoved(rootIntent)
    // Keep foreground step counter service running even if user swipes app away from recents.
    // Use JobScheduler for immediate recovery and periodic watchdog, which is exempt from
    // Android 12+ ForegroundServiceStartNotAllowedException restrictions.
    if (StepStorage.isBackgroundTrackingEnabled(this)) {
      StepJobScheduler.scheduleImmediateRecovery(applicationContext)
      StepJobScheduler.schedulePeriodicSync(applicationContext)
    }
  }

  override fun onDestroy() {
    if (instance == this) {
      instance = null
    }
    isRunning = false
    idleHandler.removeCallbacks(idleTickRunnable)
    if (screenReceiverRegistered) {
      try {
        unregisterReceiver(screenReceiver)
      } catch (e: Exception) {}
      screenReceiverRegistered = false
    }
    try {
      sensorManager?.unregisterListener(this)
    } catch (e: Exception) {}
    super.onDestroy()
  }

  override fun onBind(intent: Intent?): IBinder? {
    return null
  }

  private fun checkIdleAndBroadcast(context: Context) {
    val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
    if (pm?.isInteractive == true) {
      StepStorage.onPhoneInteractiveTick(context)
    }
    val steps = StepStorage.getTodaySteps(context)
    val idleStats = StepStorage.refreshIdleStats(context)
    notificationManager?.notify(NOTIFICATION_ID, buildNotification(steps, idleStats))
    HealthfreakStepCounterModule.notifyStepUpdate(steps, idleStats)

    // Daytime stretch nudge if continuously idle >= 2 hours (between 8 AM and 9 PM, max once per 3 hours)
    val hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
    if (!idleStats.isSleeping && hour in 8..21 && idleStats.currentIdleMinutes >= 120L) {
      if (StepStorage.shouldSendIdleReminder(context, System.currentTimeMillis())) {
        sendIdleReminderNotification(idleStats.currentIdleMinutes)
      }
    }
  }

  private fun sendIdleReminderNotification(idleMinutes: Long) {
    try {
      val launchIntent = packageManager.getLaunchIntentForPackage(packageName)?.apply {
        flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
      }
      val pendingIntent = if (launchIntent != null) {
        PendingIntent.getActivity(
          this,
          1,
          launchIntent,
          PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
      } else null

      val hoursText = if (idleMinutes >= 60) "${idleMinutes / 60}h ${idleMinutes % 60}m" else "${idleMinutes}m"
      val nudge = NotificationCompat.Builder(this, REMINDER_CHANNEL_ID)
        .setContentTitle("Time for a quick stretch")
        .setContentText("You've been inactive for $hoursText. Even a 2-minute walk helps!")
        .setSmallIcon(android.R.drawable.ic_menu_directions)
        .setAutoCancel(true)
        .setContentIntent(pendingIntent)
        .setPriority(NotificationCompat.PRIORITY_DEFAULT)
        .build()

      notificationManager?.notify(IDLE_REMINDER_NOTIFICATION_ID, nudge)
    } catch (e: Exception) {}
  }

  private fun createNotificationChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(
        CHANNEL_ID,
        "HealthFreak 24/7 Step & Idle Tracker",
        NotificationManager.IMPORTANCE_LOW
      ).apply {
        description = "Keeps step counting and idle hour tracking running continuously in background"
        setShowBadge(false)
      }
      notificationManager?.createNotificationChannel(channel)

      val reminderChannel = NotificationChannel(
        REMINDER_CHANNEL_ID,
        "Movement & Idle Reminders",
        NotificationManager.IMPORTANCE_DEFAULT
      ).apply {
        description = "Gentle reminders after long sedentary stretches"
      }
      notificationManager?.createNotificationChannel(reminderChannel)
    }
  }

  fun buildNotification(steps: Long, idleStats: StepStorage.IdleStats? = null): Notification {
    val formattedSteps = NumberFormat.getNumberInstance(Locale.US).format(steps)
    val goal = StepStorage.getStepGoal(this)
    val formattedGoal = NumberFormat.getNumberInstance(Locale.US).format(goal)

    val idle = idleStats ?: StepStorage.refreshIdleStats(this)
    val idleText = if (idle.isSleeping) {
      "Sleep mode"
    } else if (idle.idleMinutesToday >= 60) {
      val h = idle.idleMinutesToday / 60
      val m = idle.idleMinutesToday % 60
      if (m > 0) "${h}h ${m}m idle" else "${h}h idle"
    } else {
      "${idle.idleMinutesToday}m idle"
    }

    val launchIntent = packageManager.getLaunchIntentForPackage(packageName)?.apply {
      flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
    }
    val pendingIntent = if (launchIntent != null) {
      PendingIntent.getActivity(
        this,
        0,
        launchIntent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
      )
    } else null

    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setContentTitle("HealthFreak 24/7 Tracker")
      .setContentText("$formattedSteps / $formattedGoal steps • $idleText")
      .setSmallIcon(android.R.drawable.ic_menu_directions)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setContentIntent(pendingIntent)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .setCategory(NotificationCompat.CATEGORY_STATUS)
      .build()
  }
}
