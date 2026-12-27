import AsyncStorage from '@react-native-async-storage/async-storage';

// v3 invalidates prior unvalidated Wikimedia Commons results (e.g. pulao bronze bell, millet dining table)
const FOOD_IMAGE_CACHE_KEY = '@healthfreak_food_image_cache_v3';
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

const MEAT_FISH_KEYWORDS =
  /\b(chicken|beef|pork|lamb|mutton|goat|fish|salmon|tuna|shrimps?|prawns?|seafood|meat|bacon|ham|turkey|duck|venison|veal|crab|lobster|sausages?|steak|eggs?|omelet|omelette)\b/i;

const DISH_QUERY_ALIASES: [RegExp, string[]][] = [
  [/idli|sambhar|sambar/i, ['idli', 'idli sambar']],
  [/makhana|fox\s*nut|lotus\s*seed/i, ['phool makhana']],
  [/moong.*sprout|sprout.*chaat|moong.*chaat|matki.*sprout/i, ['mung bean sprout']],
  [/^(?!.*\b(?:moong|sprout)\b).*\bchaat\b/i, ['chaat', 'bhelpuri']],
  [/paneer\s*tikka/i, ['paneer tikka', 'paneer']],
  [/palak\s*paneer/i, ['palak paneer']],
  [/matar\s*paneer/i, ['matar paneer']],
  [/shahi\s*paneer/i, ['shahi paneer']],
  [/kadai\s*paneer|paneer\s*bhurji|paneer|cottage\s*cheese/i, ['paneer tikka', 'palak paneer']],
  [/dal\s*ba+ti|da+l\s*ba+t/i, ['dal baati']],
  [/dal\s*chilla|besan\s*chilla|chilla|cheela|pesarattu/i, ['pesarattu', 'masala dosa']],
  [/dosa|masala\s*dosa/i, ['masala dosa', 'pesarattu']],
  [/dal\s*makhani/i, ['dal makhani']],
  [/^(?!.*\b(?:chilla|cheela|pesarattu|khichdi)\b).*(?:dal\s*tadka|dal\s*fry|lentil\s*curry|moong\s*dal|\bdal\b)/i, ['dal makhani', 'lentil soup']],
  [/poha|kanda\s*poha/i, ['flattened rice', 'poha']],
  [/upma/i, ['upma']],
  [/khichdi/i, ['khichdi']],
  [/dhokla/i, ['dhokla']],
  [/chole|chana\s*masala|roasted\s*chana|chickpea|chana/i, ['chana masala']],
  [/rajma|kidney\s*bean/i, ['rajma']],
  [/pulao|pulav|pilaf|tahri/i, ['pilaf', 'biryani']],
  [/biryani/i, ['biryani', 'pilaf']],
  [/soya|soybean|tofu/i, ['tofu', 'edamame']],
  [/millet.*soup|vegetable.*soup|veg.*soup|moong.*soup|lentil.*soup|tomato.*soup|clear.*soup|soup/i, ['vegetable soup', 'minestrone', 'lentil soup']],
  [/paratha/i, ['paratha']],
  [/^(?!.*\b(?:paneer|palak|rajma|chole|dal|tofu|soya|chicken|egg|fish)\b).*\b(?:roti|chapati|phulka)\b/i, ['chapati']],
  [/curd|dahi|yogurt|parfait|raita/i, ['greek yogurt', 'parfait', 'raita']],
  [/oats|oatmeal|porridge|daliya/i, ['oatmeal', 'porridge']],
  [/^(?!.*\b(?:pulao|pulav|pilaf|biryani|khichdi)\b).*quinoa/i, ['quinoa']],
  [/hummus/i, ['hummus']],
  [/falafel/i, ['falafel']],
  [/shakshuka|shakshouka/i, ['shakshouka']],
  [/sushi|maki|nigiri/i, ['sushi']],
  [/ramen|udon/i, ['ramen']],
  [/miso\s*soup/i, ['miso soup']],
  [/teriyaki|bento|tempura/i, ['bento', 'tempura']],
  [/pizza|margherita/i, ['margherita pizza']],
  [/burger/i, ['hamburger', 'cheeseburger']],
  [/chowm(?:ein|ean)|hakka\s*noodles|noodles/i, ['chow mein', 'ramen']],
  [/gol\s*gapp(?:e|a)|pani\s*puri/i, ['pani puri']],
  [/momos?|dumplings?|gyoza/i, ['dumpling', 'momos']],
  [/fries|french\s*fries/i, ['french fries']],
  [/samosa/i, ['samosa']],
  [/omelette|egg\s*bhurji|boiled\s*egg|eggs|scrambled/i, ['omelette', 'scrambled eggs']],
  [/chicken\s*tikka/i, ['chicken tikka']],
  [/tandoori\s*chicken/i, ['tandoori chicken']],
  [/chicken|grilled\s*chicken|keema/i, ['grilled chicken', 'chicken curry']],
  [/fish|salmon|prawn/i, ['grilled salmon', 'salmon']],
  [/smoothie|shake/i, ['smoothie']],
  [/avocado\s*toast|toast/i, ['avocado toast']],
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

async function searchTheMealDb(query: string, allowAnimalProtein: boolean): Promise<string | null> {
  const coreWords = extractCoreFoodTokens(query);
  if (coreWords.length === 0) return null;

  const data = await fetchJsonWithTimeout(
    `https://www.themealdb.com/api/json/v1/1/search.php?s=${encodeURIComponent(query)}`
  );
  const meals = Array.isArray(data?.meals) ? data.meals : [];
  for (const m of meals) {
    const title = String(m?.strMeal || '').toLowerCase();
    const category = String(m?.strCategory || '').toLowerCase();
    const thumb = typeof m?.strMealThumb === 'string' ? m.strMealThumb.trim() : '';
    if (!allowAnimalProtein) {
      if (['beef', 'chicken', 'pork', 'lamb', 'goat', 'seafood'].includes(category)) {
        continue;
      }
      if (MEAT_FISH_KEYWORDS.test(title)) {
        continue;
      }
    }
    if (!title.includes('pancake') || coreWords.includes('pancake')) {
      const titleMatchesCore = coreWords.some((w) => title.includes(w));
      if (titleMatchesCore && thumb.startsWith('https://')) {
        return thumb;
      }
    }
  }
  return null;
}

const NON_FOOD_HEADER_BLOCKLIST =
  /\b(temple|kovil|mandir|shrine|mosque|church|cathedral|monument|ethnolinguistic|ethnic\s+group|ethnic\s+cuisine|language\s+family|municipality|district\s+in|city\s+in|state\s+in|province\s+of|river\s+in|lagoon|aquatic\s+plant|habitat|species\s+of\s+(?:flowering|plant|grass)|botanical\s+garden|album|soundtrack|film|actor|actress|politician|footballer|dragon|mythology|bronze\s+bell|chime|sculpture|statue|farm\s+field|crop\s+field|early\s+grain\s+fill|migratory\s+fish|genus\s+of)\b/i;

const NON_FOOD_EXTRACT_BLOCKLIST =
  /\b(?:is\s+a|is\s+an|refers\s+to\s+a)\s+(?:hindu\s+temple|temple|kovil|mandir|shrine|mosque|church|cathedral|monument|ancient\s+bronze|bronze\s+bell|bell|statue|sculpture|lagoon|aquatic\s+plant|flowering\s+plant|migratory\s+fish|ethnic\s+group|district|municipality)\b/i;

const BAD_IMAGE_FILENAME_BLOCKLIST =
  /(?:^|[^a-z0-9])(temple|kovil|mandir|church|mosque|flag|map|logo|diagram|chart|banner|bell|dragon|tiniu|eating|family|person|people|woman|man|child|portrait|village|hut|grain|3_types_of_lentil|lagoon|habitat|statue|sculpture|bronze|salmo_salar)(?:$|[^a-z0-9])/i;

const FOOD_SUMMARY_SIGNALS =
  /\b(dish|food|snack|breakfast|lunch|dinner|meal|cuisine|rice\s*cake|flatbread|bread|curry|lentil|soup|salad|chaat|sweet|dessert|fruit|vegetable|cereal|porridge|oat|cheese|paneer|pasta|noodle|pizza|burger|sushi|ramen|bento|cooked|edible|beverage|drink|smoothie|dumpling|pilaf|dip|spread|yogurt|bean|soybean|pancake)\b/i;

function isValidFoodImageUrl(url: unknown, allowAnimalProtein = false): url is string {
  if (typeof url !== 'string' || !url.startsWith('https://')) return false;
  if (/\.(svg|pdf|tif|tiff)(\?|$)/i.test(url)) return false;
  if (BAD_IMAGE_FILENAME_BLOCKLIST.test(url)) return false;
  if (!allowAnimalProtein) {
    const cleanFilename = decodeURIComponent(url).replace(/[_-]+/g, ' ');
    if (MEAT_FISH_KEYWORDS.test(cleanFilename)) return false;
  }
  return true;
}

function isWikipediaSummaryAboutFood(
  summary: any,
  coreWords: string[],
  allowAnimalProtein: boolean
): boolean {
  if (!summary || summary.type === 'disambiguation') return false;
  const desc = String(summary.description || '');
  const extract = String(summary.extract || '').slice(0, 380);
  const title = String(summary.title || '');
  const headerText = `${title} ${desc}`.trim();
  const text = `${title} ${desc} ${extract}`.trim();
  if (!text) return false;
  if (NON_FOOD_HEADER_BLOCKLIST.test(headerText)) return false;
  if (NON_FOOD_EXTRACT_BLOCKLIST.test(extract)) return false;
  if (!FOOD_SUMMARY_SIGNALS.test(text)) return false;
  if (!allowAnimalProtein && MEAT_FISH_KEYWORDS.test(title)) return false;
  if (coreWords.length > 0) {
    const low = text.toLowerCase();
    return coreWords.some((w) => low.includes(w));
  }
  return true;
}

async function searchWikipediaFoodPhoto(query: string, allowAnimalProtein: boolean): Promise<string | null> {
  const coreWords = extractCoreFoodTokens(query);

  // 1. Direct summary thumbnail on Wikipedia culinary article (try Sentence_case first, then Title_Case)
  const cleanQ = query.trim();
  const sentenceCase = cleanQ ? `${cleanQ[0].toUpperCase()}${cleanQ.slice(1).toLowerCase()}`.replace(/\s+/g, '_') : '';
  const titleCase = cleanQ
    .split(' ')
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
    .join('_');
  const titleCandidates = Array.from(new Set([sentenceCase, titleCase].filter(Boolean)));
  for (const candidate of titleCandidates) {
    const summary = await fetchJsonWithTimeout(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(candidate)}`
    );
    const directThumb = summary?.thumbnail?.source || summary?.originalimage?.source;
    if (isValidFoodImageUrl(directThumb, allowAnimalProtein) && isWikipediaSummaryAboutFood(summary, coreWords, allowAnimalProtein)) {
      return directThumb;
    }
  }

  // 2. Wikipedia article search fallback (only searches vetted Wikipedia encyclopedia articles, never raw Commons filenames)
  const searchUrl =
    `https://en.wikipedia.org/w/api.php?action=query&list=search&srnamespace=0` +
    `&srsearch=${encodeURIComponent(`${query} dish food`)}&srlimit=3&format=json&origin=*`;
  const searchData = await fetchJsonWithTimeout(searchUrl);
  const hits = Array.isArray(searchData?.query?.search) ? searchData.query.search : [];
  for (const hit of hits) {
    const articleTitle = String(hit?.title || '').trim();
    if (!articleTitle) continue;
    const hitSum = await fetchJsonWithTimeout(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(articleTitle.replace(/\s+/g, '_'))}`
    );
    const thumb = hitSum?.thumbnail?.source || hitSum?.originalimage?.source;
    if (isValidFoodImageUrl(thumb, allowAnimalProtein) && isWikipediaSummaryAboutFood(hitSum, coreWords, allowAnimalProtein)) {
      return thumb;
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
      const allowAnimalProtein = MEAT_FISH_KEYWORDS.test(foodName);
      let foundUrl: string | null = null;

      for (const term of terms) {
        foundUrl = await searchTheMealDb(term, allowAnimalProtein);
        if (foundUrl) break;
        foundUrl = await searchWikipediaFoodPhoto(term, allowAnimalProtein);
        if (foundUrl) break;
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
