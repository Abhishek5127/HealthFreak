import { useCallback } from 'react';
import {
  hydratePermanentMedia,
  syncMediaWithDatabase,
  getSyncedAvatarsSnapshot,
  useMediaManifestSnapshot,
} from '../services/mediaCacheService';

export interface AvatarPreset {
  id: string;
  name: string;
  tag: string;
  color: string;
  imageUrl: string;
}

const TOTAL_AVATARS = 6;

function mapSnapshotToPresets(): AvatarPreset[] {
  return getSyncedAvatarsSnapshot().map((item) => ({
    id: item.id,
    name: item.name,
    tag: item.tag,
    color: item.color,
    // Prefer permanently downloaded local file:// URI when available, else DB remote URI
    imageUrl: item.localUri || item.imageUrl,
  }));
}

export async function hydrateAvatarsFromCache(): Promise<AvatarPreset[]> {
  await hydratePermanentMedia();
  return mapSnapshotToPresets();
}

export async function fetchAvatarsFromDatabase(forceRefresh = false): Promise<AvatarPreset[]> {
  await syncMediaWithDatabase(forceRefresh);
  return mapSnapshotToPresets();
}

export function normalizePresetAvatarId(raw?: string | null): string {
  const val = String(raw || '').trim();
  const directMatch = val.match(/^avatar_(\d+)$/i);
  if (directMatch) {
    const n = parseInt(directMatch[1], 10);
    const bounded = n >= 1 ? ((n - 1) % TOTAL_AVATARS) + 1 : 1;
    return `avatar_${bounded}`;
  }
  const urlMatch = val.match(/\/avatars\/(avatar_(\d+))\b/i);
  if (urlMatch) {
    const n = parseInt(urlMatch[2], 10);
    const bounded = n >= 1 ? ((n - 1) % TOTAL_AVATARS) + 1 : 1;
    return `avatar_${bounded}`;
  }
  return '';
}

export function resolveAvatarImageUrl(
  avatarIdOrUrl?: string | null,
  catalog: AvatarPreset[] = mapSnapshotToPresets()
): string {
  const val = String(avatarIdOrUrl || '').trim();

  // If this matches one of the 6 DB-managed preset IDs or preset storage filenames,
  // always resolve via the live DB-synced catalog so permanent local files & DB updates apply immediately.
  const presetId = normalizePresetAvatarId(val);
  if (presetId) {
    const found = catalog.find((item) => item.id === presetId) || catalog[0];
    if (found?.imageUrl) return found.imageUrl;
  }

  // Exact URL match in catalog -> prefer permanently downloaded local URI
  const exactMatch = catalog.find((item) => item.imageUrl === val);
  if (exactMatch?.imageUrl) return exactMatch.imageUrl;

  if (
    val.startsWith('http://') ||
    val.startsWith('https://') ||
    val.startsWith('file://')
  ) {
    return val;
  }

  return catalog[0]?.imageUrl || '';
}

export function getCachedAvatars(): AvatarPreset[] {
  return mapSnapshotToPresets();
}

export function useAvatarsCatalog(): {
  avatars: AvatarPreset[];
  loading: boolean;
  refresh: () => Promise<AvatarPreset[]>;
} {
  const { avatars: syncedAvatars, syncNow } = useMediaManifestSnapshot();
  const mapped: AvatarPreset[] = syncedAvatars.map((item) => ({
    id: item.id,
    name: item.name,
    tag: item.tag,
    color: item.color,
    imageUrl: item.localUri || item.imageUrl,
  }));

  const refresh = useCallback(async () => {
    await syncNow();
    return mapSnapshotToPresets();
  }, [syncNow]);

  return {
    avatars: mapped,
    loading: mapped.length === 0,
    refresh,
  };
}
