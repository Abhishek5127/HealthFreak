import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const PORT = parseInt(process.env.REVIEW_PORT || '4173', 10);
const CATALOG_PATH = path.join(
  ROOT_DIR,
  'src',
  'features',
  'activity',
  'components',
  'anatomy3d',
  'curated250Catalog.json'
);
const REVIEWS_PATH = path.join(ROOT_DIR, 'docs', 'exercise_animation_reviews.json');
const HTML_PATH = path.join(__dirname, 'exercise-reviewer.html');
const ANATOMY_DIR = path.join(ROOT_DIR, 'src', 'features', 'activity', 'components', 'anatomy3d');
const WATCHED_CODE_FILES = [
  path.join(ANATOMY_DIR, 'exerciseAnimations.ts'),
  path.join(ANATOMY_DIR, 'exerciseMotionCatalog.ts'),
  path.join(ANATOMY_DIR, 'buildAnatomicalRig.ts'),
  path.join(ROOT_DIR, 'src', 'features', 'activity', 'components', 'MuscleAnatomy3D.tsx'),
];

const sseClients = new Set();
const flagWaiters = new Set();
let lastServerReviewWriteMs = 0;

function notifyFlagWaiters(entry) {
  for (const waiter of flagWaiters) {
    flagWaiters.delete(waiter);
    waiter(entry);
  }
}

function broadcastSse(eventName, payload) {
  const msg = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(msg);
    } catch {
      sseClients.delete(res);
    }
  }
}

const fileMtimes = new Map();
for (const fp of [...WATCHED_CODE_FILES, REVIEWS_PATH]) {
  try {
    fileMtimes.set(fp, fs.statSync(fp).mtimeMs);
  } catch {
    fileMtimes.set(fp, 0);
  }
}

setInterval(() => {
  const changedCode = [];
  for (const fp of WATCHED_CODE_FILES) {
    try {
      const m = fs.statSync(fp).mtimeMs;
      if (m !== (fileMtimes.get(fp) || 0)) {
        fileMtimes.set(fp, m);
        changedCode.push(path.basename(fp));
      }
    } catch {
      // Ignore transient editor lock/rename
    }
  }
  if (changedCode.length > 0) {
    const tsNow = Date.now();
    console.log(`[LiveReload] Code updated: ${changedCode.join(', ')} (v=${tsNow})`);
    broadcastSse('code-updated', { ts: tsNow, files: changedCode });
  }

  try {
    const revM = fs.statSync(REVIEWS_PATH).mtimeMs;
    if (revM !== (fileMtimes.get(REVIEWS_PATH) || 0)) {
      fileMtimes.set(REVIEWS_PATH, revM);
      if (Date.now() - lastServerReviewWriteMs > 800) {
        console.log('[LiveReload] Reviews JSON changed externally, pushing refresh');
        broadcastSse('reviews-updated', { ts: Date.now() });
      }
    }
  } catch {
    // Ignore transient atomic rename
  }
}, 400);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function readReviewsStore() {
  try {
    if (fs.existsSync(REVIEWS_PATH)) {
      const raw = fs.readFileSync(REVIEWS_PATH, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && parsed.reviews) {
        return parsed;
      }
    }
  } catch (err) {
    console.warn('[ExerciseReviewer] Could not read reviews store:', err.message);
  }
  return {
    version: 1,
    updatedAt: new Date().toISOString(),
    reviews: {},
  };
}

function writeReviewsStore(store) {
  fs.mkdirSync(path.dirname(REVIEWS_PATH), { recursive: true });
  store.updatedAt = new Date().toISOString();
  const tmp = `${REVIEWS_PATH}.tmp`;
  lastServerReviewWriteMs = Date.now();
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf-8');
  fs.renameSync(tmp, REVIEWS_PATH);
  try {
    fileMtimes.set(REVIEWS_PATH, fs.statSync(REVIEWS_PATH).mtimeMs);
  } catch {}
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 2 * 1024 * 1024) {
        reject(new Error('Body too large'));
      }
    });
    req.on('end', () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function resolveSourceFile(reqPath) {
  const safeRel = reqPath.replace(/^\/+/, '');
  const full = path.resolve(ROOT_DIR, safeRel);
  if (!full.startsWith(ROOT_DIR)) return null;

  const candidates = [
    full,
    `${full}.ts`,
    `${full}.tsx`,
    `${full}.js`,
    path.join(full, 'index.ts'),
    path.join(full, 'index.tsx'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c) && fs.statSync(c).isFile()) {
      return c;
    }
  }
  return null;
}

function rewriteAssetAndRelativeImports(jsCode, versionTag = '') {
  // Rewrite static asset/json imports so the browser fetches valid ES module wrappers (?esm=1),
  // and propagate ?v=<versionTag> on relative module imports so live hot-reloads never hit ES module cache.
  let out = jsCode.replace(
    /(from\s+['"])([^'"]+\.(?:json|glb|gltf|jpg|jpeg|png))(['"])/g,
    (_, pre, spec, post) => `${pre}${spec}?esm=1${versionTag ? `&v=${encodeURIComponent(versionTag)}` : ''}${post}`
  );
  if (versionTag) {
    out = out.replace(
      /(from\s+['"])(\.[^'"]+?)(['"])/g,
      (full, pre, spec, post) => {
        if (spec.includes('?esm=1')) return full;
        const sep = spec.includes('?') ? '&' : '?';
        return `${pre}${spec}${sep}v=${encodeURIComponent(versionTag)}${post}`;
      }
    );
  }
  return out;
}

const SHIMS = {
  '/shims/react-native.js': `
export const Platform = { OS: 'web', select: (obj) => obj?.web ?? obj?.default };
export const StyleSheet = { create: (s) => s, absoluteFill: {} };
export const View = () => null;
export const Text = () => null;
export default { Platform, StyleSheet, View, Text };
`,
  '/shims/expo-asset.js': `
export const Asset = {
  fromModule(mod) {
    const uri = typeof mod === 'string' ? mod : String(mod?.uri || mod || '');
    return {
      uri,
      localUri: uri,
      async downloadAsync() { return this; },
    };
  },
};
export default { Asset };
`,
  '/shims/expo-file-system.js': `
export class File {
  constructor(uri) { this.uri = uri; }
  async bytes() {
    const r = await fetch(this.uri);
    return new Uint8Array(await r.arrayBuffer());
  }
}
export default { File };
`,
  '/shims/react.js': `
export const useMemo = (fn) => fn();
export const useRef = (v) => ({ current: v });
export const useState = (v) => [v, () => {}];
export const useEffect = () => {};
export function createElement() { return null; }
export const Fragment = Symbol('Fragment');
export default { useMemo, useRef, useState, useEffect, createElement, Fragment };
`,
  '/shims/expo-image.js': `
export const Image = () => null;
export default { Image };
`,
};

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
    const pathname = decodeURIComponent(url.pathname);
    const isEsm = url.searchParams.get('esm') === '1';
    const versionTag = url.searchParams.get('v') || '';

    // 0. Server-Sent Events (Live Code Hot-Reload + External Reviews Sync)
    if (req.method === 'GET' && pathname === '/api/events') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
      });
      res.write(`event: connected\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`);
      sseClients.add(res);
      const ping = setInterval(() => {
        try {
          res.write(': keepalive\n\n');
        } catch {
          clearInterval(ping);
          sseClients.delete(res);
        }
      }, 20000);
      req.on('close', () => {
        clearInterval(ping);
        sseClients.delete(res);
      });
      return;
    }

    // 1. Main Reviewer Webpage
    if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
      const html = fs.readFileSync(HTML_PATH, 'utf-8');
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(html);
      return;
    }

    // 2. API: Catalog + Merged Reviews
    if (req.method === 'GET' && pathname === '/api/exercises') {
      const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf-8'));
      const store = readReviewsStore();
      const items = catalog.map((entry) => {
        const rev = store.reviews[entry.sourceId] || null;
        return {
          ...entry,
          review: rev || {
            sourceId: entry.sourceId,
            status: 'pending',
            issueNote: '',
            fixNote: '',
            updatedAt: null,
          },
        };
      });
      sendJson(res, 200, {
        total: items.length,
        updatedAt: store.updatedAt,
        items,
      });
      return;
    }

    // 3. API: Read raw reviews store
    if (req.method === 'GET' && pathname === '/api/reviews') {
      sendJson(res, 200, readReviewsStore());
      return;
    }

    // 3b. API: Long-poll until any exercise is flagged (or returns already-flagged item unless after=ts specified)
    if (req.method === 'GET' && pathname === '/api/wait-next-flag') {
      const afterIso = url.searchParams.get('after') || '';
      const afterMs = afterIso ? Date.parse(afterIso) : 0;
      const store = readReviewsStore();
      const existing = Object.values(store.reviews || {})
        .filter((r) => r && r.status === 'flagged' && (!afterMs || Date.parse(r.updatedAt || '') > afterMs))
        .sort((a, b) => Date.parse(b.updatedAt || '') - Date.parse(a.updatedAt || ''));
      if (existing.length > 0) {
        sendJson(res, 200, { flagged: true, pendingCount: existing.length, items: existing });
        return;
      }

      const timeoutMs = Math.min(300000, Math.max(5000, parseInt(url.searchParams.get('timeout') || '240000', 10)));
      const timer = setTimeout(() => {
        flagWaiters.delete(onFlagged);
        sendJson(res, 200, { flagged: false, timeout: true, items: [] });
      }, timeoutMs);

      const onFlagged = (entry) => {
        clearTimeout(timer);
        sendJson(res, 200, { flagged: true, pendingCount: 1, items: [entry] });
      };
      flagWaiters.add(onFlagged);
      req.on('close', () => {
        clearTimeout(timer);
        flagWaiters.delete(onFlagged);
      });
      return;
    }

    // 4. API: Upsert review (Approve / Flag Problem / Reset)
    if (req.method === 'POST' && pathname === '/api/reviews') {
      const body = await readJsonBody(req);
      const sourceId = String(body.sourceId || '').trim();
      const status = String(body.status || '').trim();
      if (!sourceId || !['approved', 'flagged', 'fixed_pending_recheck', 'pending'].includes(status)) {
        sendJson(res, 400, { error: 'Valid sourceId and status required' });
        return;
      }

      const store = readReviewsStore();
      if (status === 'pending') {
        delete store.reviews[sourceId];
      } else {
        const prev = store.reviews[sourceId] || {};
        const now = new Date().toISOString();
        const nextEntry = {
          sourceId,
          name: body.name || prev.name || '',
          bodyPart: body.bodyPart || prev.bodyPart || '',
          archetype: body.archetype || prev.archetype || '',
          status,
          issueNote:
            status === 'flagged'
              ? String(body.issueNote || '').trim()
              : status === 'approved'
              ? ''
              : String(body.issueNote ?? prev.issueNote ?? ''),
          fixNote:
            status === 'fixed_pending_recheck'
              ? String(body.fixNote ?? prev.fixNote ?? '').trim()
              : status === 'approved'
              ? ''
              : prev.fixNote || '',
          liveTweaks: body.liveTweaks && typeof body.liveTweaks === 'object' ? body.liveTweaks : undefined,
          source: body.source === 'voice' ? 'voice' : prev.source || 'manual',
          updatedAt: now,
          history: [
            ...(Array.isArray(prev.history) ? prev.history.slice(-15) : []),
            {
              status,
              note:
                status === 'flagged'
                  ? String(body.issueNote || '').trim()
                  : status === 'fixed_pending_recheck'
                  ? String(body.fixNote || '').trim()
                  : 'approved',
              source: body.source === 'voice' ? 'voice' : 'manual',
              at: now,
            },
          ],
        };
        store.reviews[sourceId] = nextEntry;
        if (status === 'flagged') {
          console.log(
            `[${body.source === 'voice' ? 'VOICE FLAG' : 'FLAG'}] #${sourceId} (${nextEntry.name}): ${nextEntry.issueNote}`
          );
        }
      }

      writeReviewsStore(store);
      if (status === 'flagged' && store.reviews[sourceId]) {
        notifyFlagWaiters(store.reviews[sourceId]);
      }
      sendJson(res, 200, {
        success: true,
        review: store.reviews[sourceId] || { sourceId, status: 'pending', issueNote: '', fixNote: '' },
        updatedAt: store.updatedAt,
      });
      return;
    }

    // 5. Shims for RN/Expo imports in the browser
    if (req.method === 'GET' && SHIMS[pathname]) {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(SHIMS[pathname]);
      return;
    }

    // 6. Serve node_modules/three & project src/ + assets/
    if (
      req.method === 'GET' &&
      (pathname.startsWith('/node_modules/three/') ||
        pathname.startsWith('/src/') ||
        pathname.startsWith('/assets/'))
    ) {
      const filePath = resolveSourceFile(pathname);
      if (!filePath) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(`Not found: ${pathname}`);
        return;
      }

      const ext = path.extname(filePath).toLowerCase();

      // ESM wrappers for imported assets & JSON inside TS modules
      if (isEsm && ext === '.json') {
        const jsonRaw = fs.readFileSync(filePath, 'utf-8');
        res.writeHead(200, {
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(`export default ${jsonRaw};`);
        return;
      }

      if (isEsm && ['.glb', '.gltf', '.jpg', '.jpeg', '.png'].includes(ext)) {
        const relUrl = '/' + path.relative(ROOT_DIR, filePath).replace(/\\/g, '/');
        res.writeHead(200, {
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(`export default ${JSON.stringify(relUrl)};`);
        return;
      }

      // Live-transpile TypeScript / TSX modules from the codebase
      if (ext === '.ts' || ext === '.tsx') {
        const source = fs.readFileSync(filePath, 'utf-8');
        const transpiled = ts.transpileModule(source, {
          fileName: filePath,
          compilerOptions: {
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.ESNext,
            jsx: ts.JsxEmit.React,
            esModuleInterop: true,
            verbatimModuleSyntax: false,
          },
        });
        const finalJs = rewriteAssetAndRelativeImports(transpiled.outputText, versionTag);
        res.writeHead(200, {
          'Content-Type': 'application/javascript; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(finalJs);
        return;
      }

      // Static JS / binary assets
      const mime = MIME_TYPES[ext] || 'application/octet-stream';
      const stream = fs.createReadStream(filePath);
      res.writeHead(200, {
        'Content-Type': mime,
        'Cache-Control': ext === '.glb' || ext === '.jpg' ? 'public, max-age=3600' : 'no-store',
      });
      stream.pipe(res);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  } catch (err) {
    console.error('[ExerciseReviewer] Request error:', err);
    sendJson(res, 500, { error: err?.message || 'Internal error' });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`\nHealthFreak 3D Exercise Reviewer running at http://localhost:${PORT}`);
  console.log(`Reviews stored in: ${REVIEWS_PATH}\n`);
});
