import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';

const webTimerRegistry = new Map<string, ReturnType<typeof setTimeout>[]>();

export function clearWebTimersForType(typeKey: string): void {
  const existing = webTimerRegistry.get(typeKey);
  if (existing && existing.length > 0) {
    for (const tid of existing) {
      clearTimeout(tid);
    }
  }
  webTimerRegistry.delete(typeKey);
}

export async function ensureReminderPermissionsAndChannel(options: {
  channelId: string;
  channelName: string;
  lightColor: string;
}): Promise<boolean> {
  if (Platform.OS === 'web') {
    try {
      const g = globalThis as any;
      if (typeof g?.Notification === 'undefined') {
        return false;
      }
      if (g.Notification.permission === 'granted') {
        return true;
      }
      if (g.Notification.permission !== 'denied') {
        const perm = await g.Notification.requestPermission();
        return perm === 'granted';
      }
      return false;
    } catch {
      return false;
    }
  }

  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(options.channelId, {
        name: options.channelName,
        importance: AndroidImportance.HIGH,
        sound: 'default',
        enableVibrate: false,
        showBadge: true,
        lightColor: options.lightColor,
      }).catch(() => {});
    }

    const existing = await Notifications.getPermissionsAsync();
    if (existing.status === 'granted') {
      return true;
    }
    const requested = await Notifications.requestPermissionsAsync();
    return requested.status === 'granted';
  } catch {
    return false;
  }
}

export async function cancelScheduledByDataType(typeKey: string): Promise<void> {
  clearWebTimersForType(typeKey);
  if (Platform.OS === 'web') return;
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    const matches = scheduled.filter(
      (item) => (item?.content?.data as any)?.type === typeKey
    );
    await Promise.all(
      matches.map((item) =>
        Notifications.cancelScheduledNotificationAsync(item.identifier).catch(() => {})
      )
    );
  } catch {
    // Ignore errors when querying or cancelling notifications on unsupported hosts
  }
}

export async function countUpcomingScheduledByDataType(typeKey: string): Promise<number> {
  if (Platform.OS === 'web') {
    return webTimerRegistry.get(typeKey)?.length || 0;
  }
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    return scheduled.filter((item) => (item?.content?.data as any)?.type === typeKey).length;
  } catch {
    return 0;
  }
}

export async function scheduleExactDatesForReminder(options: {
  typeKey: string;
  channelId: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  timestampsMs: number[];
}): Promise<number> {
  const now = Date.now();
  const futureTimestamps = options.timestampsMs
    .filter((ts) => Number.isFinite(ts) && ts > now + 5000)
    .sort((a, b) => a - b)
    .slice(0, 24);

  if (futureTimestamps.length === 0) {
    return 0;
  }

  if (Platform.OS === 'web') {
    clearWebTimersForType(options.typeKey);
    const g = globalThis as any;
    const timers: ReturnType<typeof setTimeout>[] = [];
    for (const ts of futureTimestamps) {
      const delayMs = ts - now;
      if (delayMs > 0 && delayMs <= 2_147_000_000) {
        const tid = setTimeout(() => {
          try {
            if (typeof g?.Notification !== 'undefined' && g.Notification.permission === 'granted') {
              new g.Notification(options.title, {
                body: options.body,
                tag: `${options.typeKey}_${ts}`,
              });
            }
          } catch {}
        }, delayMs);
        timers.push(tid);
      }
    }
    webTimerRegistry.set(options.typeKey, timers);
    return timers.length;
  }

  let scheduledCount = 0;
  for (const ts of futureTimestamps) {
    const trigger: Notifications.DateTriggerInput =
      Platform.OS === 'android'
        ? {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: ts,
            channelId: options.channelId,
            delivery: 'bestEffort',
          }
        : {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: ts,
          };

    try {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: options.title,
          body: options.body,
          data: {
            ...options.data,
            type: options.typeKey,
            scheduledForMs: ts,
          },
          sound: 'default',
          ...(Platform.OS === 'android'
            ? { priority: Notifications.AndroidNotificationPriority.HIGH }
            : {}),
        },
        trigger,
      });
      scheduledCount += 1;
    } catch {
      // Fall back without channelId/delivery if host is strict (e.g. Expo Go)
      try {
        await Notifications.scheduleNotificationAsync({
          content: {
            title: options.title,
            body: options.body,
            data: {
              ...options.data,
              type: options.typeKey,
              scheduledForMs: ts,
            },
            sound: 'default',
          },
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date: ts,
          },
        });
        scheduledCount += 1;
      } catch {}
    }
  }
  return scheduledCount;
}
