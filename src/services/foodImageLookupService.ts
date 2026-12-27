import AsyncStorage from '@react-native-async-storage/async-storage';

const FOOD_IMAGE_CACHE_KEY = '@healthfreak_food_image_cache_v1';
const CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days persistent cache
const MISS_TTL_MS = 1000 * 60 * 15; // Retry misses after 15 mins

interface CachedFoodImageEntry {
  url: string | null;
  updatedAt: number;
}

const memoryCache = new Map<string, CachedFoodImageEntry>();
const inflightRequests = new Map<string, Promise<string | null>>();
let cacheHydrated = false;
let hydratePromise: Promise<void> | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;

function normalizeFoodKey(name: string): string {
  return String(name || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b\d+\s*(g|gm|grams?|ml|oz|kcal|cal|pcs?|pieces?)\b/gi, ' ')
    .replace(/\b(homemade|healthy|high[- ]?protein|low[- ]?cal|bowl|plate|serving|logged|fresh)\b/gi, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const DISH_QUERY_ALIASES: [RegExp, string[]][] = [
  [/paneer\s*tikka/i, ['paneer', 'paneer tikka', 'indian cheese']],
  [/paneer|cottage\s*cheese/i, ['paneer', 'matar paneer', 'palak paneer']],
  [/dal\s*ba+ti|da+l\s*ba+t/i, ['dal baati', 'dal bati', 'rajasthani thali', 'lentil curry']],
  [/dal\s*chilla|chilla|besan/i, ['chickpea', 'lentil', 'crepe']],
  [/moong|sprouts|chaat/i, ['lentil salad', 'sprouts salad', 'chickpea salad']],
  [/soya|soybean|tofu/i, ['tofu', 'fried rice', 'teriyaki']],
  [/curd|dahi|yogurt|parfait/i, ['greek yogurt', 'yogurt', 'berry parfait']],
  [/oats|oatmeal|porridge/i, ['porridge', 'oatmeal', 'overnight oats']],
  [/sushi|maki|nigiri/i, ['sushi', 'salmon sushi', 'japanese sushi']],
  [/ramen|udon|miso\s*soup/i, ['ramen', 'japanese ramen', 'miso soup']],
  [/teriyaki|bento|tempura/i, ['bento', 'chicken teriyaki', 'tempura']],
  [/pizza|margherita/i, ['pizza', 'margherita pizza']],
  [/burger/i, ['burger', 'cheeseburger', 'hamburger']],
  [/chowm(?:ein|ean)|hakka\s*noodles|noodles/i, ['chow mein', 'stir fry noodles', 'noodles']],
  [/gol\s*gapp(?:e|a)|pani\s*puri/i, ['panipuri', 'pani puri', 'chaat']],
  [/momos?|dumplings?|gyoza/i, ['momos', 'dumplings']],
  [/fries|french\s*fries/i, ['french fries', 'fries']],
  [/samosa/i, ['samosa']],
  [/poha|upma|idli|dosa|khichdi|biryani|pulao|dal|roti|chapati|paratha/i, []],
  [/omelette|egg\s*bhurji|boiled\s*egg|eggs/i, ['omelette', 'scrambled eggs', 'poached eggs']],
  [/chicken|grilled\s*chicken/i, ['grilled chicken', 'chicken breast', 'chicken salad']],
  [/fish|salmon/i, ['grilled salmon', 'baked salmon']],
  [/smoothie|shake/i, ['smoothie', 'protein shake']],
  [/avocado\s*toast|toast/i, ['avocado toast', 'toast']],
];

function buildSearchTerms(rawName: string, ingredients?: string[]): string[] {
  const clean = normalizeFoodKey(rawName);
  const terms: string[] = [];
  if (clean) terms.push(clean);

  for (const [pattern, aliases] of DISH_QUERY_ALIASES) {
    if (pattern.test(rawName) || pattern.test(clean)) {
      for (const alias of aliases) {
        if (alias && !terms.includes(alias)) terms.push(alias);
      }
    }
  }

  const words = clean.split(' ').filter((w) => w.length >= 3);
  if (words.length >= 2) {
    const twoWords = `${words[0]} ${words[1]}`;
    if (!terms.includes(twoWords)) terms.push(twoWords);
  }
  if (words.length >= 1 && !terms.includes(words[0])) {
    terms.push(words[0]);
  }

  if (Array.isArray(ingredients)) {
    for (const ing of ingredients.slice(0, 2)) {
      const k = normalizeFoodKey(ing);
      if (k && !terms.includes(k)) terms.push(k);
    }
  }

  return terms.slice(0, 4);
}

async function ensureHydrated(): Promise<void> {
  if (cacheHydrated) return;
  if (hydratePromise) return hydratePromise;
  hydratePromise = (async () => {
    try {
      const raw = await AsyncStorage.getItem(FOOD_IMAGE_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, CachedFoodImageEntry>;
        const now = Date.now();
        for (const [k, v] of Object.entries(parsed || {})) {
          if (v && typeof v.updatedAt === 'number' && now - v.updatedAt < CACHE_TTL_MS && v.url) {
            memoryCache.set(k, v);
          }
        }
      }
    } catch {
      // Ignore storage corruption
    } finally {
      cacheHydrated = true;
    }
  })();
  return hydratePromise;
}

function schedulePersistCache(): void {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      const out: Record<string, CachedFoodImageEntry> = {};
      for (const [k, v] of memoryCache.entries()) {
        if (v.url) out[k] = v;
      }
      void AsyncStorage.setItem(FOOD_IMAGE_CACHE_KEY, JSON.stringify(out)).catch(() => {});
    } catch {}
  }, 500);
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 3500): Promise<any | null> {
  const controller = new AbortController();
  const tid = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(tid);
  }
}

async function searchTheMealDb(query: string): Promise<string | null> {
  const data = await fetchJsonWithTimeout(
    `https://www.themealdb.com/api/json/v1/1/search.php?s=${encodeURIComponent(query)}`
  );
  const meals = Array.isArray(data?.meals) ? data.meals : [];
  for (const m of meals) {
    const thumb = typeof m?.strMealThumb === 'string' ? m.strMealThumb.trim() : '';
    if (thumb.startsWith('https://')) {
      return thumb;
    }
  }
  return null;
}

async function searchWikipediaFoodPhoto(query: string): Promise<string | null> {
  // 1. Direct summary thumbnail on Wikipedia
  const titleGuess = query
    .split(' ')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
    .join('_');
  const summary = await fetchJsonWithTimeout(
    `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(titleGuess)}`
  );
  const directThumb = summary?.thumbnail?.source || summary?.originalimage?.source;
  if (
    typeof directThumb === 'string' &&
    directThumb.startsWith('https://') &&
    !/\.(svg|pdf)(\?|$)/i.test(directThumb)
  ) {
    return directThumb;
  }

  // 2. Wikimedia Commons image search fallback (CORS-friendly, completely key-free)
  const commonsUrl =
    `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6` +
    `&gsrsearch=${encodeURIComponent(`${query} food`)}&gsrlimit=5&prop=imageinfo` +
    `&iiprop=url|mime|size&iiurlwidth=500&format=json&origin=*`;
  const commons = await fetchJsonWithTimeout(commonsUrl);
  const pages = commons?.query?.pages ? Object.values<any>(commons.query.pages) : [];
  for (const page of pages) {
    const info = Array.isArray(page?.imageinfo) ? page.imageinfo[0] : null;
    const mime = String(info?.mime || '').toLowerCase();
    const candidate = String(info?.thumburl || info?.url || '').trim();
    const width = Number(info?.thumbwidth || info?.width || 0);
    if (
      candidate.startsWith('https://') &&
      (mime.includes('jpeg') || mime.includes('jpg') || mime.includes('png') || mime.includes('webp')) &&
      !/\.(svg|pdf|tif|tiff)(\?|$)/i.test(candidate) &&
      (width === 0 || width >= 180)
    ) {
      return candidate;
    }
  }

  return null;
}

export function getCachedFreeFoodImageUri(foodName: string): string | null {
  const key = normalizeFoodKey(foodName);
  if (!key) return null;
  const hit = memoryCache.get(key);
  if (hit && hit.url && Date.now() - hit.updatedAt < CACHE_TTL_MS) {
    return hit.url;
  }
  return null;
}

/**
 * Resolves a real, key-free photograph URL for any food via TheMealDB & Wikimedia Commons.
 * Never throws; returns null when offline/unmatched so local bundled food fallbacks render cleanly.
 */
export async function resolveFreeFoodImageUri(
  foodName: string,
  ingredients?: string[]
): Promise<string | null> {
  const key = normalizeFoodKey(foodName);
  if (!key) return null;

  await ensureHydrated();

  const existing = memoryCache.get(key);
  const now = Date.now();
  if (existing) {
    const ttl = existing.url ? CACHE_TTL_MS : MISS_TTL_MS;
    if (now - existing.updatedAt < ttl) {
      return existing.url;
    }
  }

  const inflight = inflightRequests.get(key);
  if (inflight) return inflight;

  const task = (async () => {
    try {
      const terms = buildSearchTerms(foodName, ingredients);
      let foundUrl: string | null = null;

      for (const term of terms) {
        foundUrl = await searchTheMealDb(term);
        if (foundUrl) break;
      }

      if (!foundUrl) {
        for (const term of terms.slice(0, 2)) {
          foundUrl = await searchWikipediaFoodPhoto(term);
          if (foundUrl) break;
        }
      }

      memoryCache.set(key, { url: foundUrl, updatedAt: Date.now() });
      if (foundUrl) {
        schedulePersistCache();
      }
      return foundUrl;
    } catch {
      return null;
    } finally {
      inflightRequests.delete(key);
    }
  })();

  inflightRequests.set(key, task);
  return task;
}

/**
 * Prefetches stock food images for a small batch of visible food cards in parallel.
 */
export async function prefetchFoodImages(
  items: { id: string; name: string; ingredients?: string[] }[]
): Promise<Record<string, string>> {
  const resolved: Record<string, string> = {};
  await Promise.all(
    items.slice(0, 12).map(async (item) => {
      const url = await resolveFreeFoodImageUri(item.name, item.ingredients);
      if (url) {
        resolved[item.id] = url;
      }
    })
  );
  return resolved;
}
