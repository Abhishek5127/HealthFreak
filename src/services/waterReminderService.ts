import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  cancelScheduledByDataType,
  countUpcomingScheduledByDataType,
  ensureReminderPermissionsAndChannel,
  scheduleExactDatesForReminder,
} from './reminderNotificationHelper';

export interface WaterReminderConfig {
  enabled: boolean;
  intervalMinutes: number;
  updatedAt: string;
}

const STORAGE_KEY = 'HEALTHFREAK_WATER_REMINDER_INTERVAL_V3';
const WATER_CHANNEL_ID = 'water-reminders';
const WATER_NOTIFICATION_TYPE = 'water_hydration_reminder';

export const DEFAULT_WATER_REMINDER_CONFIG: WaterReminderConfig = {
  enabled: false,
  intervalMinutes: 120,
  updatedAt: '',
};

export function formatIntervalDuration(totalMinutes: number): string {
  const safeMin = Math.max(5, Math.min(360, Math.round(totalMinutes)));
  if (safeMin < 60) {
    return `${safeMin} minute${safeMin === 1 ? '' : 's'}`;
  }
  const hrs = Math.floor(safeMin / 60);
  const mins = safeMin % 60;
  if (mins === 0) {
    return `${hrs} hour${hrs === 1 ? '' : 's'}`;
  }
  return `${hrs} hr ${mins} min`;
}

export async function loadWaterReminderConfig(): Promise<WaterReminderConfig> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_WATER_REMINDER_CONFIG;
    const parsed = JSON.parse(raw) as Partial<WaterReminderConfig>;
    const rawMins = Number(parsed.intervalMinutes);
    const intervalMinutes = Number.isFinite(rawMins)
      ? Math.max(5, Math.min(360, Math.round(rawMins)))
      : 120;
    return {
      enabled: Boolean(parsed.enabled),
      intervalMinutes,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
    };
  } catch {
    return DEFAULT_WATER_REMINDER_CONFIG;
  }
}

async function scheduleUpcomingWaterDates(intervalMinutes: number): Promise<number> {
  const intervalMs = Math.max(60_000, intervalMinutes * 60_000);
  const now = Date.now();
  // Queue 16 exact alarm triggers ahead so Android Doze won't swallow repeating TIME_INTERVAL alarms.
  const timestampsMs = Array.from({ length: 16 }, (_, idx) => now + (idx + 1) * intervalMs);
  return scheduleExactDatesForReminder({
    typeKey: WATER_NOTIFICATION_TYPE,
    channelId: WATER_CHANNEL_ID,
    title: 'Time to hydrate',
    body: `Your ${formatIntervalDuration(intervalMinutes)} water check-in — take a quick sip.`,
    data: { intervalMinutes },
    timestampsMs,
  });
}

export async function saveAndScheduleIntervalWaterReminder(
  intervalMinutes: number
): Promise<{ saved: boolean; permissionGranted: boolean; config: WaterReminderConfig }> {
  const cleanMinutes = Math.max(5, Math.min(360, Math.round(intervalMinutes)));
  const cleanConfig: WaterReminderConfig = {
    enabled: true,
    intervalMinutes: cleanMinutes,
    updatedAt: new Date().toISOString(),
  };

  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(cleanConfig));
  } catch {}

  const granted = await ensureReminderPermissionsAndChannel({
    channelId: WATER_CHANNEL_ID,
    channelName: 'Hydration Reminders',
    lightColor: '#38BDF8',
  });

  await cancelScheduledByDataType(WATER_NOTIFICATION_TYPE);
  if (granted) {
    await scheduleUpcomingWaterDates(cleanMinutes);
  }

  return { saved: true, permissionGranted: granted, config: cleanConfig };
}

export async function resyncWaterReminderNotifications(): Promise<void> {
  try {
    const cfg = await loadWaterReminderConfig();
    if (!cfg.enabled || !cfg.intervalMinutes) return;

    const granted = await ensureReminderPermissionsAndChannel({
      channelId: WATER_CHANNEL_ID,
      channelName: 'Hydration Reminders',
      lightColor: '#38BDF8',
    });
    if (!granted) return;

    const upcoming = await countUpcomingScheduledByDataType(WATER_NOTIFICATION_TYPE);
    if (upcoming < 6) {
      await cancelScheduledByDataType(WATER_NOTIFICATION_TYPE);
      await scheduleUpcomingWaterDates(cfg.intervalMinutes);
    }
  } catch {}
}

export async function cancelWaterReminderNotifications(): Promise<void> {
  try {
    await AsyncStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_WATER_REMINDER_CONFIG, updatedAt: new Date().toISOString() })
    );
  } catch {}
  await cancelScheduledByDataType(WATER_NOTIFICATION_TYPE);
}
