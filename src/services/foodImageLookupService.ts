import AsyncStorage from '@react-native-async-storage/async-storage';

// v2 invalidates prior unvalidated Wikipedia/TheMealDB cache entries (e.g. non-food landmarks or roast meat)
const FOOD_IMAGE_CACHE_KEY = '@healthfreak_food_image_cache_v2';
const CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 30;
const MISS_TTL_MS = 1000 * 60 * 15;

interface CachedFoodImageEntry {
  url: string | null;
  updatedAt: number;
}

const memoryCache = new Map<string, CachedFoodImageEntry>();
const inflightRequests = new Map<string, Promise<string | null>>();
let cacheHydrated = false;
let hydratePromise: Promise<void> | null = null;
let persistTimer: ReturnType<typeof setTimeout> | null = null;

// Cooking styles, regions, and marketing adjectives that must NEVER be queried alone as dish nouns
const NON_DISH_DESCRIPTOR_WORDS = new Set([
  'south',
  'north',
  'east',
  'west',
  'indian',
  'homemade',
  'healthy',
  'high',
  'protein',
  'low',
  'cal',
  'calorie',
  'calories',
  'carb',
  'fat',
  'bowl',
  'plate',
  'serving',
  'logged',
  'fresh',
  'roasted',
  'steamed',
  'grilled',
  'boiled',
  'baked',
  'fried',
  'sauteed',
  'saute',
  'crispy',
  'crisp',
  'spicy',
  'mild',
  'classic',
  'traditional',
  'style',
  'light',
  'veggie',
  'veggies',
  'vegetable',
  'vegetables',
  'mixed',
  'platter',
  'cup',
  'without',
  'ghee',
  'oil',
  'less',
  'extra',
  'plain',
  'skin',
  'glow',
  'power',
  'special',
  'delight',
  'rich',
  'iron',
  'and',
  'with',
  'for',
  'the',
]);

function normalizeFoodKey(name: string): string {
  return String(name || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b\d+\s*(g|gm|grams?|ml|oz|kcal|cal|pcs?|pieces?)\b/gi, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractCoreFoodTokens(raw: string): string[] {
  return normalizeFoodKey(raw)
    .split(' ')
    .filter((w) => w.length >= 3 && !NON_DISH_DESCRIPTOR_WORDS.has(w));
}

const DISH_QUERY_ALIASES: [RegExp, string[]][] = [
  [/idli|sambhar|sambar/i, ['idli', 'idli sambar']],
  [/makhana|fox\s*nut|lotus\s*seed/i, ['roasted makhana', 'phool makhana']],
  [/moong.*sprout|sprout.*chaat|moong.*chaat|sprouts/i, ['sprout chaat', 'moong sprouts']],
  [/paneer\s*tikka/i, ['paneer tikka', 'paneer']],
  [/palak\s*paneer/i, ['palak paneer', 'paneer']],
  [/paneer\s*bhurji|paneer|cottage\s*cheese/i, ['paneer bhurji', 'paneer']],
  [/dal\s*ba+ti|da+l\s*ba+t/i, ['dal bati', 'dal baati']],
  [/dal\s*chilla|besan\s*chilla|chilla|cheela/i, ['besan chilla', 'cheela', 'lentil crepe']],
  [/dosa|masala\s*dosa/i, ['masala dosa', 'dosa']],
  [/poha|kanda\s*poha/i, ['poha']],
  [/upma/i, ['upma']],
  [/khichdi/i, ['khichdi']],
  [/chole|chana\s*masala/i, ['chole bhature', 'chana masala']],
  [/rajma/i, ['rajma']],
  [/soya|soybean|tofu/i, ['tofu', 'teriyaki']],
  [/curd|dahi|yogurt|parfait/i, ['greek yogurt', 'yogurt', 'berry parfait']],
  [/oats|oatmeal|porridge/i, ['oatmeal', 'porridge', 'overnight oats']],
  [/sushi|maki|nigiri/i, ['sushi', 'sushi platter']],
  [/ramen|udon|miso\s*soup/i, ['ramen', 'miso soup']],
  [/teriyaki|bento|tempura/i, ['bento', 'chicken teriyaki', 'tempura']],
  [/pizza|margherita/i, ['margherita pizza', 'pizza']],
  [/burger/i, ['hamburger', 'burger', 'cheeseburger']],
  [/chowm(?:ein|ean)|hakka\s*noodles|noodles/i, ['chow mein', 'hakka noodles']],
  [/gol\s*gapp(?:e|a)|pani\s*puri/i, ['pani puri', 'panipuri']],
  [/momos?|dumplings?|gyoza/i, ['momos', 'dumplings']],
  [/fries|french\s*fries/i, ['french fries']],
  [/samosa/i, ['samosa']],
  [/omelette|egg\s*bhurji|boiled\s*egg|eggs/i, ['omelette', 'scrambled eggs']],
  [/chicken|grilled\s*chicken/i, ['grilled chicken', 'chicken breast']],
  [/fish|salmon/i, ['grilled salmon', 'salmon']],
  [/smoothie|shake/i, ['smoothie']],
  [/avocado\s*toast|toast/i, ['avocado toast']],
  [/biryani/i, ['biryani']],
  [/pulao|pulav/i, ['pulao']],
  [/paratha/i, ['paratha', 'aloo paratha']],
  [/roti|chapati|phulka/i, ['chapati', 'roti']],
];

function buildSearchTerms(rawName: string, ingredients?: string[]): string[] {
  const clean = normalizeFoodKey(rawName);
  const coreTokens = extractCoreFoodTokens(rawName);
  const terms: string[] = [];

  // Prefer curated dish aliases first so composite titles ("South Indian Idli & Veggie")
  // match exact dish nouns ("idli") instead of region keywords ("south indian").
  for (const [pattern, aliases] of DISH_QUERY_ALIASES) {
    if (pattern.test(rawName) || pattern.test(clean)) {
      for (const alias of aliases) {
        if (alias && !terms.includes(alias)) terms.push(alias);
      }
    }
  }

  if (coreTokens.length >= 2) {
    const corePhrase = coreTokens.slice(0, 3).join(' ');
    if (corePhrase && !terms.includes(corePhrase)) terms.push(corePhrase);
  }
  if (clean && coreTokens.length > 0 && !terms.includes(clean)) {
    terms.push(clean);
  }
  if (coreTokens.length === 1 && !terms.includes(coreTokens[0])) {
    terms.push(coreTokens[0]);
  }

  if (Array.isArray(ingredients) && terms.length < 3) {
    for (const ing of ingredients.slice(0, 2)) {
      const ingCore = extractCoreFoodTokens(ing);
      const ingPhrase = ingCore.slice(0, 2).join(' ');
      if (ingPhrase && !terms.includes(ingPhrase)) {
        terms.push(ingPhrase);
      }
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

async function fetchJsonWithTimeout(url: string, timeoutMs = 4000): Promise<any | null> {
  const controller = new AbortController();
  const tid = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'Api-User-Agent': 'HealthFreak/1.0',
      },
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
  const coreWords = extractCoreFoodTokens(query);
  if (coreWords.length === 0) return null;

  const data = await fetchJsonWithTimeout(
    `https://www.themealdb.com/api/json/v1/1/search.php?s=${encodeURIComponent(query)}`
  );
  const meals = Array.isArray(data?.meals) ? data.meals : [];
  for (const m of meals) {
    const title = String(m?.strMeal || '').toLowerCase();
    const thumb = typeof m?.strMealThumb === 'string' ? m.strMealThumb.trim() : '';
    const titleMatchesCore = coreWords.some((w) => title.includes(w));
    if (titleMatchesCore && thumb.startsWith('https://')) {
      return thumb;
    }
  }
  return null;
}

const NON_FOOD_SUMMARY_BLOCKLIST =
  /\b(temple|kovil|mandir|shrine|mosque|church|cathedral|monument|ethnolinguistic|ethnic\s+group|language\s+family|municipality|district\s+in|city\s+in|state\s+in|province\s+of|river\s+in|lagoon|aquatic\s+plant|habitat|species\s+of\s+flowering|botanical\s+garden|album|soundtrack|film|actor|actress|politician|footballer)\b/i;

const FOOD_SUMMARY_SIGNALS =
  /\b(dish|food|snack|breakfast|lunch|dinner|meal|cuisine|rice\s*cake|flatbread|bread|curry|lentil|soup|salad|chaat|sweet|dessert|fruit|vegetable|cereal|porridge|oat|cheese|paneer|pasta|noodle|pizza|burger|sushi|ramen|bento|cooked|edible|beverage|drink|smoothie|dumpling)\b/i;

function isWikipediaSummaryAboutFood(summary: any, coreWords: string[]): boolean {
  if (!summary || summary.type === 'disambiguation') return false;
  const desc = String(summary.description || '');
  const extract = String(summary.extract || '').slice(0, 360);
  const text = `${desc} ${extract}`.trim();
  if (!text) return false;
  if (NON_FOOD_SUMMARY_BLOCKLIST.test(text)) return false;
  if (!FOOD_SUMMARY_SIGNALS.test(text)) return false;
  if (coreWords.length > 0) {
    const low = `${summary.title || ''} ${text}`.toLowerCase();
    return coreWords.some((w) => low.includes(w));
  }
  return true;
}

const NON_FOOD_COMMONS_FILENAME =
  /\b(temple|kovil|mandir|church|mosque|flag|map|logo|diagram|chart|banner|buy|online|packet|packaging|wrapper|advert|advertisement|shop|store|market|district|lagoon|habitat|pond|lake|flower|leaf|statue|portrait|person|street|building)\b/i;

async function searchWikipediaFoodPhoto(query: string): Promise<string | null> {
  const coreWords = extractCoreFoodTokens(query);

  // 1. Direct summary thumbnail on Wikipedia (validated to confirm it depicts a real food/dish, never a landmark or plant habitat)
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
    !/\.(svg|pdf)(\?|$)/i.test(directThumb) &&
    isWikipediaSummaryAboutFood(summary, coreWords)
  ) {
    return directThumb;
  }

  // 2. Wikimedia Commons image search fallback (clean filename filtering + token scoring)
  const commonsUrl =
    `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6` +
    `&gsrsearch=${encodeURIComponent(query)}&gsrlimit=8&prop=imageinfo` +
    `&iiprop=url|mime|size&iiurlwidth=500&format=json&origin=*`;
  const commons = await fetchJsonWithTimeout(commonsUrl);
  const pages = commons?.query?.pages ? Object.values<any>(commons.query.pages) : [];

  const rankedCandidates: { url: string; score: number }[] = [];
  for (const page of pages) {
    const fileTitle = String(page?.title || '');
    if (NON_FOOD_COMMONS_FILENAME.test(fileTitle)) continue;

    const info = Array.isArray(page?.imageinfo) ? page.imageinfo[0] : null;
    const mime = String(info?.mime || '').toLowerCase();
    const candidate = String(info?.thumburl || info?.url || '').trim();
    const width = Number(info?.thumbwidth || info?.width || 0);
    if (
      !candidate.startsWith('https://') ||
      !(mime.includes('jpeg') || mime.includes('jpg') || mime.includes('png') || mime.includes('webp')) ||
      /\.(svg|pdf|tif|tiff)(\?|$)/i.test(candidate) ||
      (width > 0 && width < 180)
    ) {
      continue;
    }

    const lowTitle = fileTitle.toLowerCase();
    const hitCount = coreWords.filter((w) => lowTitle.includes(w)).length;
    if (coreWords.length > 0 && hitCount === 0) continue;

    rankedCandidates.push({
      url: candidate,
      score: hitCount * 10 - (lowTitle.length > 65 ? 2 : 0),
    });
  }

  rankedCandidates.sort((a, b) => b.score - a.score);
  return rankedCandidates[0]?.url || null;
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
        for (const term of terms.slice(0, 3)) {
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
