import AsyncStorage from '@react-native-async-storage/async-storage';
import { SyncEvent, SyncEventType } from './syncTypes';

const OUTBOX_STORAGE_KEY = '@healthfreak:sync_outbox:v1';
const MAX_QUEUE_SIZE = 500;

function generateUUID(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export class SyncQueue {
  private static memoryQueue: SyncEvent[] | null = null;

  /**
   * Loads the current persistent queue from AsyncStorage.
   */
  public static async loadQueue(): Promise<SyncEvent[]> {
    if (this.memoryQueue !== null) {
      return this.memoryQueue;
    }

    try {
      const raw = await AsyncStorage.getItem(OUTBOX_STORAGE_KEY);
      if (raw) {
        this.memoryQueue = JSON.parse(raw);
      } else {
        this.memoryQueue = [];
      }
    } catch (err: any) {
      console.warn('[SyncQueue] Failed to load queue from storage:', err?.message);
      this.memoryQueue = [];
    }

    return this.memoryQueue || [];
  }

  /**
   * Persists the in-memory queue to AsyncStorage.
   */
  private static async persistQueue(): Promise<void> {
    if (!this.memoryQueue) return;
    try {
      await AsyncStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(this.memoryQueue));
    } catch (err: any) {
      console.warn('[SyncQueue] Failed to persist queue to storage:', err?.message);
    }
  }

  /**
   * Appends an event to the persistent queue.
   */
  public static async enqueue(
    type: SyncEventType,
    localDate: string,
    payload: Record<string, any>
  ): Promise<SyncEvent> {
    const queue = await this.loadQueue();

    const event: SyncEvent = {
      id: generateUUID(),
      type,
      localDate,
      payload,
      createdAt: new Date().toISOString(),
      retryCount: 0,
    };

    // If queue exceeds limit, drop oldest items to maintain bounded memory footprint
    if (queue.length >= MAX_QUEUE_SIZE) {
      queue.splice(0, queue.length - MAX_QUEUE_SIZE + 1);
    }

    queue.push(event);
    await this.persistQueue();
    return event;
  }

  /**
   * Peeks up to `limit` items from the front of the queue.
   */
  public static async peek(limit: number = 50): Promise<SyncEvent[]> {
    const queue = await this.loadQueue();
    return queue.slice(0, limit);
  }

  /**
   * Removes events by their IDs after successful server acknowledgement.
   */
  public static async remove(ids: string[]): Promise<void> {
    if (!ids || ids.length === 0) return;
    const queue = await this.loadQueue();
    const idSet = new Set(ids);
    this.memoryQueue = queue.filter((item) => !idSet.has(item.id));
    await this.persistQueue();
  }

  /**
   * Increments retry count on events that experienced transient errors.
   */
  public static async incrementRetry(ids: string[]): Promise<void> {
    if (!ids || ids.length === 0) return;
    const queue = await this.loadQueue();
    const idSet = new Set(ids);

    for (const item of queue) {
      if (idSet.has(item.id)) {
        item.retryCount = (item.retryCount || 0) + 1;
      }
    }

    await this.persistQueue();
  }

  /**
   * Returns current pending queue length.
   */
  public static async size(): Promise<number> {
    const queue = await this.loadQueue();
    return queue.length;
  }

  /**
   * Clears all queued items (e.g. on logout).
   */
  public static async clear(): Promise<void> {
    this.memoryQueue = [];
    try {
      await AsyncStorage.removeItem(OUTBOX_STORAGE_KEY);
    } catch {}
  }
}
