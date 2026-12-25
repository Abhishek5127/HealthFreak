import { useState, useEffect, useCallback } from 'react';
import { Platform } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getBackendBaseUrl } from './aiChatService';
import { supabase } from './supabaseClient';

export interface SyncedAvatarItem {
  assetKey: string;
  id: string;
  name: string;
  tag: string;
  color: string;
  imageUrl: string;
  versionTag: string;
  localUri: string;
}

export interface SyncedMediaItem {
  assetKey: string;
  category: string;
  imageUrl: string;
  versionTag: string;
  localUri: string;
}

interface PersistedManifest {
  version: number;
  lastSyncedAt: number;
  avatars: Record<string, SyncedAvatarItem>;
  media: Record<string, SyncedMediaItem>;
}

const MANIFEST_STORAGE_KEY = '@healthfreak_permanent_media_manifest_v2';
const MEDIA_FOLDER_NAME = 'healthfreak_media';
const SYNC_COOLDOWN_MS = 15_000;

let manifestState: PersistedManifest = {
  version: 2,
  lastSyncedAt: 0,
  avatars: {},
  media: {},
};

let hydrated = false;
let inflightSync: Promise<void> | null = null;
const manifestListeners = new Set<() => void>();

function emitManifestChange(): void {
  for (const listener of manifestListeners) {
    try {
      listener();
    } catch {}
  }
}

function simpleHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

function buildFallbackVersionTag(version: unknown, updatedAt: unknown, imageUrl: string): string {
  const ts = updatedAt ? new Date(String(updatedAt)).getTime() : 0;
  return `${String(version || '1')}_${Number.isFinite(ts) ? ts : 0}_${simpleHash(imageUrl)}`;
}

function appendVersionParam(url: string, versionTag: string): string {
  if (!url) return '';
  if (url.startsWith('file://')) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}v=${encodeURIComponent(versionTag)}`;
}

function extractExtension(url: string): string {
  try {
    const clean = url.split('?')[0].split('#')[0];
    const match = clean.match(/\.([a-zA-Z0-9]{2,5})$/);
    if (match) return match[1].toLowerCase();
  } catch {}
  return 'webp';
}

function getMediaDirectory(): Directory | null {
  if (Platform.OS === 'web') return null;
  try {
    const dir = new Directory(Paths.document, MEDIA_FOLDER_NAME);
    if (!dir.exists) {
      dir.create({ intermediates: true, idempotent: true });
    }
    return dir;
  } catch (err: any) {
    console.warn('[MediaCache] Failed to open document media directory:', err?.message);
    return null;
  }
}

function isLocalFileValid(uri?: string | null): boolean {
  if (Platform.OS === 'web') return Boolean(uri && (uri.startsWith('http://') || uri.startsWith('https://')));
  if (!uri || !uri.startsWith('file://')) return false;
  try {
    const f = new File(uri);
    return Boolean(f.exists && f.size > 0);
  } catch {
    return false;
  }
}

function safeDeleteLocalFile(uri?: string | null): void {
  if (Platform.OS === 'web' || !uri || !uri.startsWith('file://')) return;
  try {
    const f = new File(uri);
    if (f.exists) {
      f.delete();
    }
  } catch {}
}

async function persistManifest(): Promise<void> {
  try {
    await AsyncStorage.setItem(MANIFEST_STORAGE_KEY, JSON.stringify(manifestState));
  } catch {}
}

async function downloadToPermanentFile(params: {
  assetKey: string;
  remoteUrl: string;
  versionTag: string;
  previousLocalUri?: string | null;
}): Promise<string> {
  const { assetKey, remoteUrl, versionTag, previousLocalUri } = params;
  const fetchUrl = appendVersionParam(remoteUrl, versionTag);

  if (Platform.OS === 'web') {
    return fetchUrl;
  }

  const dir = getMediaDirectory();
  if (!dir) return fetchUrl;

  const safePrefix = assetKey.replace(/[^a-zA-Z0-9_-]/g, '_');
  const ext = extractExtension(remoteUrl);
  const targetName = `${safePrefix}_${simpleHash(versionTag)}.${ext}`;
  const targetFile = new File(dir, targetName);

  // Already permanently stored for this exact DB version
  if (targetFile.exists && targetFile.size > 0) {
    if (previousLocalUri && previousLocalUri !== targetFile.uri) {
      safeDeleteLocalFile(previousLocalUri);
    }
    return targetFile.uri;
  }

  const tmpName = `${safePrefix}_${Date.now()}.tmp`;
  const tmpFile = new File(dir, tmpName);
  try {
    safeDeleteLocalFile(tmpFile.uri);
    await File.downloadFileAsync(fetchUrl, tmpFile, { idempotent: true });
    if (!tmpFile.exists || tmpFile.size <= 0) {
      throw new Error(`Empty download for ${assetKey}`);
    }
    if (previousLocalUri && previousLocalUri !== targetFile.uri) {
      safeDeleteLocalFile(previousLocalUri);
    }
    if (targetFile.exists) {
      targetFile.delete();
    }
    tmpFile.moveSync(targetFile);
    return targetFile.uri;
  } catch (err) {
    safeDeleteLocalFile(tmpFile.uri);
    throw err;
  }
}

function pruneOrphanedFiles(): void {
  if (Platform.OS === 'web') return;
  try {
    const dir = getMediaDirectory();
    if (!dir) return;
    const activeUris = new Set<string>();
    for (const a of Object.values(manifestState.avatars)) {
      if (a.localUri) activeUris.add(a.localUri);
    }
    for (const m of Object.values(manifestState.media)) {
      if (m.localUri) activeUris.add(m.localUri);
    }
    for (const entry of dir.list()) {
      if (entry instanceof File && !activeUris.has(entry.uri)) {
        try {
          entry.delete();
        } catch {}
      }
    }
  } catch {}
}

/**
 * Restores permanently downloaded media manifest synchronously into memory
 * and validates that local document files still exist on disk.
 */
export async function hydratePermanentMedia(): Promise<void> {
  if (hydrated) return;
  hydrated = true;
  try {
    const raw = await AsyncStorage.getItem(MANIFEST_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<PersistedManifest>;
    const restoredAvatars: Record<string, SyncedAvatarItem> = {};
    const restoredMedia: Record<string, SyncedMediaItem> = {};

    if (parsed?.avatars && typeof parsed.avatars === 'object') {
      for (const [k, item] of Object.entries(parsed.avatars)) {
        if (!item?.id || !item?.imageUrl) continue;
        const validLocal = isLocalFileValid(item.localUri) ? item.localUri : '';
        restoredAvatars[k] = {
          ...item,
          localUri: validLocal,
        };
      }
    }

    if (parsed?.media && typeof parsed.media === 'object') {
      for (const [k, item] of Object.entries(parsed.media)) {
        if (!item?.assetKey || !item?.imageUrl) continue;
        const validLocal = isLocalFileValid(item.localUri) ? item.localUri : '';
        restoredMedia[k] = {
          ...item,
          localUri: validLocal,
        };
      }
    }

    manifestState = {
      version: 2,
      lastSyncedAt: Number(parsed?.lastSyncedAt || 0),
      avatars: restoredAvatars,
      media: restoredMedia,
    };
    emitManifestChange();
  } catch {}
}

async function fetchDatabaseManifest(): Promise<{
  avatars: {
    assetKey: string;
    id: string;
    name: string;
    tag: string;
    color: string;
    imageUrl: string;
    versionTag: string;
  }[];
  mediaAssets: {
    assetKey: string;
    category: string;
    imageUrl: string;
    versionTag: string;
  }[];
} | null> {
  // 1. Primary backend manifest endpoint
  try {
    const res = await fetch(`${getBackendBaseUrl()}/api/auth/media-manifest`);
    if (res.ok) {
      const json = await res.json();
      if (json?.success && (Array.isArray(json.avatars) || Array.isArray(json.mediaAssets))) {
        return {
          avatars: Array.isArray(json.avatars) ? json.avatars : [],
          mediaAssets: Array.isArray(json.mediaAssets) ? json.mediaAssets : [],
        };
      }
    }
  } catch {}

  // 2. Direct Supabase DB read fallback
  try {
    const [avatarQ, mediaQ] = await Promise.all([
      supabase
        .from('avatars')
        .select('id, name, tag, color, image_url, version, updated_at')
        .eq('is_active', true)
        .order('sort_order', { ascending: true })
        .limit(6),
      supabase
        .from('app_media_assets')
        .select('asset_key, category, image_url, version, updated_at')
        .eq('is_active', true)
        .order('asset_key', { ascending: true }),
    ]);

    if (!avatarQ.error || !mediaQ.error) {
      return {
        avatars: (avatarQ.data || []).map((r: any) => ({
          assetKey: `avatar.${r.id}`,
          id: String(r.id),
          name: String(r.name || 'Member'),
          tag: String(r.tag || 'Wellness'),
          color: String(r.color || '#52C480'),
          imageUrl: String(r.image_url),
          versionTag: buildFallbackVersionTag(r.version, r.updated_at, String(r.image_url)),
        })),
        mediaAssets: (mediaQ.data || []).map((r: any) => ({
          assetKey: String(r.asset_key),
          category: String(r.category || 'general'),
          imageUrl: String(r.image_url),
          versionTag: buildFallbackVersionTag(r.version, r.updated_at, String(r.image_url)),
        })),
      };
    }
  } catch {}

  return null;
}

/**
 * Cross-checks all permanently cached avatars and app images against the database manifest.
 * - Unchanged entries stay instant on disk (`file://`) with 0 network transfer.
 * - Added or developer-updated DB rows download atomically, replace the old file, and update UI live.
 * - Removed / deactivated DB rows are deleted cleanly from local storage.
 */
export async function syncMediaWithDatabase(forceRefresh = false): Promise<void> {
  await hydratePermanentMedia();

  if (inflightSync) {
    return inflightSync;
  }

  const elapsed = Date.now() - manifestState.lastSyncedAt;
  const hasAnyCached = Object.keys(manifestState.avatars).length > 0;
  if (!forceRefresh && hasAnyCached && elapsed < SYNC_COOLDOWN_MS) {
    return;
  }

  inflightSync = (async () => {
    const dbManifest = await fetchDatabaseManifest();
    if (!dbManifest) return;

    const nextAvatarKeys = new Set(dbManifest.avatars.map((a) => a.assetKey));
    const nextMediaKeys = new Set(dbManifest.mediaAssets.map((m) => m.assetKey));

    // 1. Delete entries removed from DB
    let dirty = false;
    for (const [k, existing] of Object.entries(manifestState.avatars)) {
      if (!nextAvatarKeys.has(k)) {
        safeDeleteLocalFile(existing.localUri);
        delete manifestState.avatars[k];
        dirty = true;
      }
    }
    for (const [k, existing] of Object.entries(manifestState.media)) {
      if (!nextMediaKeys.has(k)) {
        safeDeleteLocalFile(existing.localUri);
        delete manifestState.media[k];
        dirty = true;
      }
    }

    // 2. Build download work queue (prioritizing avatars & mood images first)
    interface DownloadTaskItem {
      kind: 'avatar' | 'media';
      priority: number;
      key: string;
      remoteUrl: string;
      versionTag: string;
      previousLocalUri?: string;
    }
    const queue: DownloadTaskItem[] = [];

    for (const av of dbManifest.avatars) {
      const existing = manifestState.avatars[av.assetKey];
      const fileOk = isLocalFileValid(existing?.localUri);
      const isUpToDate =
        fileOk &&
        existing?.versionTag === av.versionTag &&
        existing?.imageUrl === av.imageUrl;

      // Update metadata immediately while preserving existing localUri until replacement downloads
      manifestState.avatars[av.assetKey] = {
        assetKey: av.assetKey,
        id: av.id,
        name: av.name,
        tag: av.tag,
        color: av.color,
        imageUrl: av.imageUrl,
        versionTag: isUpToDate ? existing.versionTag : existing?.versionTag || av.versionTag,
        localUri: fileOk ? existing!.localUri : appendVersionParam(av.imageUrl, av.versionTag),
      };

      if (!isUpToDate) {
        queue.push({
          kind: 'avatar',
          priority: 1,
          key: av.assetKey,
          remoteUrl: av.imageUrl,
          versionTag: av.versionTag,
          previousLocalUri: existing?.localUri,
        });
      }
    }

    for (const item of dbManifest.mediaAssets) {
      const existing = manifestState.media[item.assetKey];
      const fileOk = isLocalFileValid(existing?.localUri);
      const isUpToDate =
        fileOk &&
        existing?.versionTag === item.versionTag &&
        existing?.imageUrl === item.imageUrl;

      manifestState.media[item.assetKey] = {
        assetKey: item.assetKey,
        category: item.category,
        imageUrl: item.imageUrl,
        versionTag: isUpToDate ? existing.versionTag : existing?.versionTag || item.versionTag,
        localUri: fileOk ? existing!.localUri : appendVersionParam(item.imageUrl, item.versionTag),
      };

      if (!isUpToDate) {
        queue.push({
          kind: 'media',
          priority: item.category === 'mood' ? 1 : item.category === 'food_scan' || item.category === 'logo' ? 2 : 3,
          key: item.assetKey,
          remoteUrl: item.imageUrl,
          versionTag: item.versionTag,
          previousLocalUri: existing?.localUri,
        });
      }
    }

    manifestState.lastSyncedAt = Date.now();
    if (dirty || queue.length > 0) {
      await persistManifest();
      emitManifestChange();
    }

    if (queue.length === 0) {
      pruneOrphanedFiles();
      return;
    }

    queue.sort((a, b) => a.priority - b.priority);

    // 3. Process download queue concurrently (max 3 workers) and replace old files atomically
    let cursor = 0;
    const workerCount = Math.min(3, queue.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (cursor < queue.length) {
        const idx = cursor++;
        const task = queue[idx];
        try {
          const downloadedUri = await downloadToPermanentFile({
            assetKey: task.key,
            remoteUrl: task.remoteUrl,
            versionTag: task.versionTag,
            previousLocalUri: task.previousLocalUri,
          });
          if (task.kind === 'avatar' && manifestState.avatars[task.key]) {
            manifestState.avatars[task.key] = {
              ...manifestState.avatars[task.key],
              localUri: downloadedUri,
              versionTag: task.versionTag,
            };
          } else if (task.kind === 'media' && manifestState.media[task.key]) {
            manifestState.media[task.key] = {
              ...manifestState.media[task.key],
              localUri: downloadedUri,
              versionTag: task.versionTag,
            };
          }
          emitManifestChange();
        } catch (err: any) {
          console.warn(`[MediaCache] Download skipped for ${task.key}:`, err?.message);
        }
      }
    });

    await Promise.all(workers);
    pruneOrphanedFiles();
    await persistManifest();
    emitManifestChange();
  })().finally(() => {
    inflightSync = null;
  });

  return inflightSync;
}

export function getSyncedAvatarsSnapshot(): SyncedAvatarItem[] {
  return Object.values(manifestState.avatars).sort((a, b) => a.id.localeCompare(b.id));
}

export function getResolvedMediaUri(assetKey: string, fallbackUrl = ''): string {
  const entry = manifestState.media[assetKey];
  if (entry?.localUri) return entry.localUri;
  if (entry?.imageUrl) return appendVersionParam(entry.imageUrl, entry.versionTag);
  return fallbackUrl;
}

export function useMediaUri(assetKey: string, fallbackUrl = ''): string {
  const [uri, setUri] = useState<string>(() => getResolvedMediaUri(assetKey, fallbackUrl));

  useEffect(() => {
    let mounted = true;
    const refreshFromState = () => {
      if (mounted) {
        setUri(getResolvedMediaUri(assetKey, fallbackUrl));
      }
    };
    manifestListeners.add(refreshFromState);
    hydratePermanentMedia().then(refreshFromState).catch(() => {});
    syncMediaWithDatabase(false).catch(() => {});
    return () => {
      mounted = false;
      manifestListeners.delete(refreshFromState);
    };
  }, [assetKey, fallbackUrl]);

  return uri;
}

export function useMediaManifestSnapshot(): {
  avatars: SyncedAvatarItem[];
  syncNow: () => Promise<void>;
} {
  const [avatars, setAvatars] = useState<SyncedAvatarItem[]>(() => getSyncedAvatarsSnapshot());

  useEffect(() => {
    let mounted = true;
    const listener = () => {
      if (mounted) setAvatars(getSyncedAvatarsSnapshot());
    };
    manifestListeners.add(listener);
    hydratePermanentMedia()
      .then(listener)
      .catch(() => {});
    syncMediaWithDatabase(false).catch(() => {});

    return () => {
      mounted = false;
      manifestListeners.delete(listener);
    };
  }, []);

  const syncNow = useCallback(async () => {
    await syncMediaWithDatabase(true);
  }, []);

  return { avatars, syncNow };
}
