import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  cancelScheduledByDataType,
  countUpcomingScheduledByDataType,
  ensureReminderPermissionsAndChannel,
  scheduleExactDatesForReminder,
} from './reminderNotificationHelper';

export interface SpfTimerConfig {
  enabled: boolean;
  intervalMinutes: number;
  appliedAtIso: string | null;
}

const SPF_STORAGE_KEY = 'HEALTHFREAK_SPF_REAPPLY_V1';
const SPF_CHANNEL_ID = 'skincare-spf-reminders';
const SPF_NOTIFICATION_TYPE = 'skincare_spf_reapply';

export const DEFAULT_SPF_TIMER_CONFIG: SpfTimerConfig = {
  enabled: false,
  intervalMinutes: 120,
  appliedAtIso: null,
};

export function formatSpfDuration(totalMinutes: number): string {
  const safeMin = Math.max(15, Math.min(360, Math.round(totalMinutes)));
  const hrs = Math.floor(safeMin / 60);
  const mins = safeMin % 60;
  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
}

export function getSpfRemainingMinutes(cfg: SpfTimerConfig, nowMs: number = Date.now()): number {
  if (!cfg.enabled || !cfg.appliedAtIso) return 0;
  const startMs = Date.parse(cfg.appliedAtIso);
  if (!Number.isFinite(startMs)) return 0;
  const elapsedMin = Math.max(0, Math.floor((nowMs - startMs) / 60000));
  return Math.max(0, cfg.intervalMinutes - elapsedMin);
}

export async function loadSpfTimerConfig(): Promise<SpfTimerConfig> {
  try {
    const raw = await AsyncStorage.getItem(SPF_STORAGE_KEY);
    if (!raw) return DEFAULT_SPF_TIMER_CONFIG;
    const parsed = JSON.parse(raw) as Partial<SpfTimerConfig>;
    const rawMins = Number(parsed.intervalMinutes);
    const intervalMinutes = Number.isFinite(rawMins)
      ? Math.max(15, Math.min(360, Math.round(rawMins)))
      : 120;
    return {
      enabled: Boolean(parsed.enabled),
      intervalMinutes,
      appliedAtIso: typeof parsed.appliedAtIso === 'string' ? parsed.appliedAtIso : null,
    };
  } catch {
    return DEFAULT_SPF_TIMER_CONFIG;
  }
}

async function scheduleExactSpfReapply(targetMs: number, cleanMinutes: number): Promise<void> {
  await scheduleExactDatesForReminder({
    typeKey: SPF_NOTIFICATION_TYPE,
    channelId: SPF_CHANNEL_ID,
    title: 'Time to reapply SPF',
    body: `It has been ${formatSpfDuration(cleanMinutes)} — top up sun protection to keep your skin barrier shielded.`,
    data: { intervalMinutes: cleanMinutes },
    timestampsMs: [targetMs],
  });
}

export async function applySpfAndScheduleReminder(
  intervalMinutes: number
): Promise<SpfTimerConfig> {
  const cleanMinutes = Math.max(15, Math.min(360, Math.round(intervalMinutes)));
  const nowIso = new Date().toISOString();
  const nextConfig: SpfTimerConfig = {
    enabled: true,
    intervalMinutes: cleanMinutes,
    appliedAtIso: nowIso,
  };

  try {
    await AsyncStorage.setItem(SPF_STORAGE_KEY, JSON.stringify(nextConfig));
  } catch {}

  const granted = await ensureReminderPermissionsAndChannel({
    channelId: SPF_CHANNEL_ID,
    channelName: 'SPF & Skincare Reminders',
    lightColor: '#E6AF2E',
  });

  await cancelScheduledByDataType(SPF_NOTIFICATION_TYPE);
  if (granted) {
    await scheduleExactSpfReapply(Date.now() + cleanMinutes * 60_000, cleanMinutes);
  }

  return nextConfig;
}

export async function resyncSpfReminderNotifications(): Promise<void> {
  try {
    const cfg = await loadSpfTimerConfig();
    if (!cfg.enabled || !cfg.appliedAtIso) return;
    const startMs = Date.parse(cfg.appliedAtIso);
    if (!Number.isFinite(startMs)) return;
    const targetMs = startMs + cfg.intervalMinutes * 60_000;
    if (targetMs <= Date.now() + 5000) return;

    const granted = await ensureReminderPermissionsAndChannel({
      channelId: SPF_CHANNEL_ID,
      channelName: 'SPF & Skincare Reminders',
      lightColor: '#E6AF2E',
    });
    if (!granted) return;

    const count = await countUpcomingScheduledByDataType(SPF_NOTIFICATION_TYPE);
    if (count === 0) {
      await scheduleExactSpfReapply(targetMs, cfg.intervalMinutes);
    }
  } catch {}
}

const SKINCARE_DONE_PREFIX = 'HEALTHFREAK_ROUTINE_SKINCARE_DONE_V1_';

export async function loadSkincareDoneMap(dateKey: string): Promise<Record<string, boolean>> {
  try {
    const raw = await AsyncStorage.getItem(`${SKINCARE_DONE_PREFIX}${dateKey}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export async function saveSkincareDoneMap(
  dateKey: string,
  map: Record<string, boolean>
): Promise<void> {
  try {
    await AsyncStorage.setItem(`${SKINCARE_DONE_PREFIX}${dateKey}`, JSON.stringify(map));
  } catch {}
}
