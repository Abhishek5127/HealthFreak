"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.mapsRouter = void 0;
const express_1 = require("express");
const tileSessionCache = new Map();
const GOOGLE_DARK_STYLES = [
    { elementType: 'geometry', stylers: [{ color: '#141c17' }] },
    { elementType: 'labels.text.stroke', stylers: [{ color: '#0d1410' }] },
    { elementType: 'labels.text.fill', stylers: [{ color: '#9eb5a6' }] },
    {
        featureType: 'administrative.locality',
        elementType: 'labels.text.fill',
        stylers: [{ color: '#e2ede6' }],
    },
    {
        featureType: 'poi.park',
        elementType: 'geometry',
        stylers: [{ color: '#1c2b22' }],
    },
    {
        featureType: 'poi.park',
        elementType: 'labels.text.fill',
        stylers: [{ color: '#7ae69e' }],
    },
    {
        featureType: 'road',
        elementType: 'geometry',
        stylers: [{ color: '#243129' }],
    },
    {
        featureType: 'road',
        elementType: 'geometry.stroke',
        stylers: [{ color: '#17201b' }],
    },
    {
        featureType: 'road.highway',
        elementType: 'geometry',
        stylers: [{ color: '#33463b' }],
    },
    {
        featureType: 'road.highway',
        elementType: 'labels.text.fill',
        stylers: [{ color: '#f3d19c' }],
    },
    {
        featureType: 'water',
        elementType: 'geometry',
        stylers: [{ color: '#0c1821' }],
    },
];
function getGoogleMapsKey() {
    return (process.env.GOOGLE_MAPS_API_KEY?.trim() ||
        process.env.GOOGLE_PLACES_API_KEY?.trim() ||
        '');
}
function getMapboxToken() {
    return (process.env.MAPBOX_ACCESS_TOKEN?.trim() ||
        process.env.EXPO_PUBLIC_MAPBOX_TOKEN?.trim() ||
        '');
}
async function createGoogleTileSession(style, apiKey) {
    const existing = tileSessionCache.get(style);
    if (existing && existing.expiryMs > Date.now() + 60_000) {
        return existing.session;
    }
    const region = process.env.GOOGLE_MAPS_REGION?.trim() || 'IN';
    const language = process.env.GOOGLE_MAPS_LANGUAGE?.trim() || 'en-IN';
    let body;
    if (style === 'satellite') {
        body = {
            mapType: 'satellite',
            layerTypes: ['layerRoadmap'],
            language,
            region,
            scale: 'scaleFactor2x',
            highDpi: true,
        };
    }
    else if (style === 'dark') {
        body = {
            mapType: 'roadmap',
            styles: GOOGLE_DARK_STYLES,
            language,
            region,
            scale: 'scaleFactor2x',
            highDpi: true,
        };
    }
    else {
        body = {
            mapType: 'roadmap',
            language,
            region,
            scale: 'scaleFactor2x',
            highDpi: true,
        };
    }
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 6000);
    try {
        const res = await fetch(`https://tile.googleapis.com/v1/createSession?key=${encodeURIComponent(apiKey)}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: controller.signal,
        });
        clearTimeout(tid);
        if (!res.ok) {
            const txt = await res.text().catch(() => '');
            console.warn(`[MapsRouter] createSession failed (${res.status}):`, txt.slice(0, 220));
            return null;
        }
        const json = await res.json();
        const session = String(json?.session || '').trim();
        if (!session)
            return null;
        const expiryIso = json?.expiry;
        const expiryMs = expiryIso
            ? new Date(expiryIso).getTime()
            : Date.now() + 10 * 24 * 3600 * 1000;
        tileSessionCache.set(style, {
            session,
            expiryMs: Number.isFinite(expiryMs) ? expiryMs : Date.now() + 6 * 3600 * 1000,
        });
        return session;
    }
    catch (err) {
        clearTimeout(tid);
        console.warn('[MapsRouter] createSession error:', err?.message || err);
        return null;
    }
}
function dedupePlaceParts(parts) {
    const out = [];
    const seen = new Set();
    for (const raw of parts) {
        const val = String(raw || '').trim();
        if (!val)
            continue;
        const norm = val.toLowerCase();
        if (seen.has(norm))
            continue;
        seen.add(norm);
        out.push(val);
    }
    return out;
}
function shorten(value, maxLen = 18) {
    const cleaned = value.trim();
    if (!cleaned)
        return '';
    if (cleaned.length <= maxLen)
        return cleaned;
    return `${cleaned.slice(0, maxLen - 1).trim()}…`;
}
function parseGoogleGeocodeResults(results, lat, lng) {
    if (!Array.isArray(results) || results.length === 0)
        return null;
    let streetNumber = '';
    let route = '';
    let premise = '';
    let sublocality3 = '';
    let sublocality2 = '';
    let sublocality1 = '';
    let neighborhood = '';
    let locality = '';
    let district = '';
    let state = '';
    let postal = '';
    let bestFormatted = '';
    for (const r of results.slice(0, 4)) {
        if (!bestFormatted && typeof r?.formatted_address === 'string') {
            bestFormatted = r.formatted_address;
        }
        const comps = Array.isArray(r?.address_components) ? r.address_components : [];
        for (const c of comps) {
            const types = Array.isArray(c?.types) ? c.types : [];
            const longName = String(c?.long_name || '').trim();
            if (!longName)
                continue;
            if (!streetNumber && types.includes('street_number'))
                streetNumber = longName;
            if (!route && types.includes('route'))
                route = longName;
            if (!premise && (types.includes('premise') || types.includes('subpremise'))) {
                premise = longName;
            }
            if (!sublocality3 && types.includes('sublocality_level_3'))
                sublocality3 = longName;
            if (!sublocality2 && types.includes('sublocality_level_2'))
                sublocality2 = longName;
            if (!sublocality1 && types.includes('sublocality_level_1'))
                sublocality1 = longName;
            if (!neighborhood && types.includes('neighborhood'))
                neighborhood = longName;
            if (!locality && types.includes('locality'))
                locality = longName;
            if (!district && types.includes('administrative_area_level_2'))
                district = longName;
            if (!state && types.includes('administrative_area_level_1'))
                state = longName;
            if (!postal && types.includes('postal_code'))
                postal = longName;
        }
    }
    const combinedStreet = [streetNumber, route].filter(Boolean).join(' ');
    const pillCandidate = combinedStreet ||
        premise ||
        sublocality3 ||
        sublocality2 ||
        neighborhood ||
        sublocality1 ||
        locality ||
        'Your Spot';
    const heroTitleRight = sublocality1 ||
        locality ||
        district ||
        state ||
        'Live Area';
    const cleanStreet = combinedStreet ||
        premise ||
        sublocality3 ||
        sublocality2 ||
        neighborhood ||
        `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    const addressParts = dedupePlaceParts([
        sublocality2 && sublocality2.toLowerCase() !== cleanStreet.toLowerCase()
            ? sublocality2
            : '',
        sublocality1,
        locality,
        state,
        postal,
    ]);
    const trimmedFormatted = bestFormatted
        .replace(/,\s*(India|United States|USA|UK)$/i, '')
        .trim();
    return {
        pillLabel: shorten(pillCandidate, 18) || 'Your Spot',
        postalOrCode: postal || `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}`,
        placeTitle: shorten(heroTitleRight, 20),
        street: cleanStreet,
        address: addressParts.join(', ') ||
            trimmedFormatted ||
            `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
        provider: 'google',
    };
}
exports.mapsRouter = (0, express_1.Router)();
/**
 * GET /api/maps/status
 * Reports active high-accuracy map provider without exposing any API secrets.
 */
exports.mapsRouter.get('/status', (_req, res) => {
    const googleKey = getGoogleMapsKey();
    const mapboxToken = getMapboxToken();
    if (googleKey) {
        return res.json({
            configured: true,
            provider: 'google',
            capabilities: { hybridTiles: true, geocoding: true, places: true },
        });
    }
    if (mapboxToken) {
        return res.json({
            configured: true,
            provider: 'mapbox',
            capabilities: { hybridTiles: true, geocoding: true, places: true },
        });
    }
    return res.json({
        configured: false,
        provider: 'fallback',
        capabilities: { hybridTiles: false, geocoding: false, places: false },
    });
});
/**
 * GET /api/maps/tiles/:style/:z/:x/:y
 * Streams crisp Google Hybrid/Street/Dark tiles (or Mapbox tiles) while keeping API keys server-side.
 */
exports.mapsRouter.get('/tiles/:style/:z/:x/:y', async (req, res) => {
    const rawStyle = String(req.params.style || 'satellite');
    const style = rawStyle === 'streets' || rawStyle === 'dark' ? rawStyle : 'satellite';
    const z = parseInt(String(req.params.z || ''), 10);
    const x = parseInt(String(req.params.x || ''), 10);
    const y = parseInt(String(req.params.y || ''), 10);
    if (!Number.isInteger(z) ||
        !Number.isInteger(x) ||
        !Number.isInteger(y) ||
        z < 0 ||
        z > 22 ||
        x < 0 ||
        y < 0) {
        return res.status(400).json({ error: 'Invalid tile coordinates' });
    }
    const googleKey = getGoogleMapsKey();
    const mapboxToken = getMapboxToken();
    if (googleKey) {
        const fetchGoogleTile = async (session) => {
            const controller = new AbortController();
            const tid = setTimeout(() => controller.abort(), 7000);
            try {
                const tileUrl = `https://tile.googleapis.com/v1/2dtiles/${z}/${x}/${y}?session=${encodeURIComponent(session)}&key=${encodeURIComponent(googleKey)}`;
                const upstream = await fetch(tileUrl, { signal: controller.signal });
                clearTimeout(tid);
                return upstream;
            }
            catch {
                clearTimeout(tid);
                return null;
            }
        };
        let session = await createGoogleTileSession(style, googleKey);
        if (!session) {
            return res.status(502).json({ error: 'Google tile session unavailable' });
        }
        let upstream = await fetchGoogleTile(session);
        if (upstream && (upstream.status === 400 || upstream.status === 403)) {
            tileSessionCache.delete(style);
            session = await createGoogleTileSession(style, googleKey);
            if (session) {
                upstream = await fetchGoogleTile(session);
            }
        }
        if (!upstream || !upstream.ok) {
            return res.status(upstream?.status || 502).json({ error: 'Tile fetch failed' });
        }
        const buf = Buffer.from(await upstream.arrayBuffer());
        const contentType = upstream.headers.get('content-type') || 'image/png';
        res.setHeader('Content-Type', contentType);
        res.setHeader('Cache-Control', 'public, max-age=86400');
        return res.send(buf);
    }
    if (mapboxToken) {
        const mbStyle = style === 'dark'
            ? 'mapbox/dark-v11'
            : style === 'streets'
                ? 'mapbox/streets-v12'
                : 'mapbox/satellite-streets-v12';
        const tileUrl = `https://api.mapbox.com/styles/v1/${mbStyle}/tiles/256/${z}/${x}/${y}@2x?access_token=${encodeURIComponent(mapboxToken)}`;
        const controller = new AbortController();
        const tid = setTimeout(() => controller.abort(), 7000);
        try {
            const upstream = await fetch(tileUrl, { signal: controller.signal });
            clearTimeout(tid);
            if (!upstream.ok) {
                return res.status(upstream.status).json({ error: 'Mapbox tile fetch failed' });
            }
            const buf = Buffer.from(await upstream.arrayBuffer());
            res.setHeader('Content-Type', upstream.headers.get('content-type') || 'image/png');
            res.setHeader('Cache-Control', 'public, max-age=86400');
            return res.send(buf);
        }
        catch {
            clearTimeout(tid);
            return res.status(502).json({ error: 'Mapbox tile upstream error' });
        }
    }
    return res.status(503).json({ error: 'No map provider key configured' });
});
/**
 * GET /api/maps/reverse?lat=...&lng=...
 * High-accuracy reverse geocoding via Google Geocoding API (or Mapbox v6).
 */
exports.mapsRouter.get('/reverse', async (req, res) => {
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90) {
        return res.status(400).json({ error: 'Invalid lat/lng' });
    }
    const googleKey = getGoogleMapsKey();
    const mapboxToken = getMapboxToken();
    if (googleKey) {
        const controller = new AbortController();
        const tid = setTimeout(() => controller.abort(), 5000);
        try {
            const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${encodeURIComponent(`${lat.toFixed(6)},${lng.toFixed(6)}`)}&language=en&key=${encodeURIComponent(googleKey)}`;
            const upstream = await fetch(url, { signal: controller.signal });
            clearTimeout(tid);
            if (!upstream.ok) {
                return res.status(502).json({ error: 'Google Geocoding failed' });
            }
            const json = await upstream.json();
            if (json?.status !== 'OK' || !Array.isArray(json?.results)) {
                return res.status(404).json({ error: json?.error_message || 'No address found' });
            }
            const parsed = parseGoogleGeocodeResults(json.results, lat, lng);
            if (!parsed) {
                return res.status(404).json({ error: 'No address found' });
            }
            return res.json(parsed);
        }
        catch {
            clearTimeout(tid);
            return res.status(502).json({ error: 'Google Geocoding timeout' });
        }
    }
    if (mapboxToken) {
        const controller = new AbortController();
        const tid = setTimeout(() => controller.abort(), 5000);
        try {
            const url = `https://api.mapbox.com/search/geocode/v6/reverse?longitude=${encodeURIComponent(lng.toFixed(6))}&latitude=${encodeURIComponent(lat.toFixed(6))}&access_token=${encodeURIComponent(mapboxToken)}`;
            const upstream = await fetch(url, { signal: controller.signal });
            clearTimeout(tid);
            if (!upstream.ok)
                return res.status(502).json({ error: 'Mapbox reverse failed' });
            const json = await upstream.json();
            const props = json?.features?.[0]?.properties || {};
            const ctx = props?.context || {};
            const street = String(ctx?.street?.name || props?.name || '').trim();
            const neighborhood = String(ctx?.neighborhood?.name || ctx?.locality?.name || '').trim();
            const place = String(ctx?.place?.name || ctx?.district?.name || '').trim();
            const region = String(ctx?.region?.name || '').trim();
            const postal = String(ctx?.postcode?.name || '').trim();
            return res.json({
                pillLabel: shorten(street || neighborhood || place || 'Your Spot', 18),
                postalOrCode: postal || `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}`,
                placeTitle: shorten(place || neighborhood || region || 'Live Area', 20),
                street: street || neighborhood || `${lat.toFixed(5)}, ${lng.toFixed(5)}`,
                address: dedupePlaceParts([neighborhood, place, region, postal]).join(', '),
                provider: 'mapbox',
            });
        }
        catch {
            clearTimeout(tid);
            return res.status(502).json({ error: 'Mapbox reverse timeout' });
        }
    }
    return res.status(503).json({ error: 'No map provider key configured' });
});
/**
 * GET /api/maps/search?q=...&lat=...&lng=...
 * High-accuracy place & address search via Google Places (New) + Geocoding fallback.
 */
exports.mapsRouter.get('/search', async (req, res) => {
    const q = String(req.query.q || '').trim();
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    if (q.length < 2) {
        return res.json({ results: [] });
    }
    const googleKey = getGoogleMapsKey();
    const mapboxToken = getMapboxToken();
    if (googleKey) {
        // 1. Try Places API (New) Text Search
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 5000);
        try {
            const payload = {
                textQuery: q,
                maxResultCount: 5,
                languageCode: 'en',
            };
            if (Number.isFinite(lat) && Number.isFinite(lng)) {
                payload.locationBias = {
                    circle: {
                        center: { latitude: lat, longitude: lng },
                        radius: 15000.0,
                    },
                };
            }
            const placesRes = await fetch('https://places.googleapis.com/v1/places:searchText', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'X-Goog-Api-Key': googleKey,
                    'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location',
                },
                body: JSON.stringify(payload),
                signal: ctrl.signal,
            });
            clearTimeout(tid);
            if (placesRes.ok) {
                const json = await placesRes.json();
                const places = Array.isArray(json?.places) ? json.places : [];
                if (places.length > 0) {
                    return res.json({
                        results: places
                            .map((p, idx) => ({
                            id: String(p?.id || `gp_${idx}`),
                            title: String(p?.displayName?.text || q),
                            subtitle: String(p?.formattedAddress || ''),
                            point: {
                                lat: Number(p?.location?.latitude),
                                lng: Number(p?.location?.longitude),
                            },
                        }))
                            .filter((r) => Number.isFinite(r.point.lat) && Number.isFinite(r.point.lng)),
                    });
                }
            }
        }
        catch {
            clearTimeout(tid);
        }
        // 2. Fallback to Google Geocoding API (if only Geocoding API is enabled without Places New)
        const geoCtrl = new AbortController();
        const geoTid = setTimeout(() => geoCtrl.abort(), 5000);
        try {
            const boundsParam = Number.isFinite(lat) && Number.isFinite(lng)
                ? `&bounds=${(lat - 0.15).toFixed(4)},${(lng - 0.15).toFixed(4)}|${(lat + 0.15).toFixed(4)},${(lng + 0.15).toFixed(4)}`
                : '';
            const geoUrl = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(q)}${boundsParam}&language=en&key=${encodeURIComponent(googleKey)}`;
            const geoRes = await fetch(geoUrl, { signal: geoCtrl.signal });
            clearTimeout(geoTid);
            if (geoRes.ok) {
                const json = await geoRes.json();
                const results = Array.isArray(json?.results) ? json.results : [];
                return res.json({
                    results: results
                        .slice(0, 5)
                        .map((r, idx) => {
                        const formatted = String(r?.formatted_address || '');
                        const parts = formatted.split(',').map((s) => s.trim());
                        return {
                            id: String(r?.place_id || `gg_${idx}`),
                            title: parts[0] || q,
                            subtitle: parts.slice(1).join(', '),
                            point: {
                                lat: Number(r?.geometry?.location?.lat),
                                lng: Number(r?.geometry?.location?.lng),
                            },
                        };
                    })
                        .filter((r) => Number.isFinite(r.point.lat) && Number.isFinite(r.point.lng)),
                });
            }
        }
        catch {
            clearTimeout(geoTid);
        }
    }
    if (mapboxToken) {
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 5000);
        try {
            const prox = Number.isFinite(lat) && Number.isFinite(lng)
                ? `&proximity=${lng.toFixed(4)},${lat.toFixed(4)}`
                : '';
            const url = `https://api.mapbox.com/search/geocode/v6/forward?q=${encodeURIComponent(q)}${prox}&limit=5&access_token=${encodeURIComponent(mapboxToken)}`;
            const upstream = await fetch(url, { signal: ctrl.signal });
            clearTimeout(tid);
            if (upstream.ok) {
                const json = await upstream.json();
                const features = Array.isArray(json?.features) ? json.features : [];
                return res.json({
                    results: features.map((f, idx) => ({
                        id: String(f?.id || `mb_${idx}`),
                        title: String(f?.properties?.name || q),
                        subtitle: String(f?.properties?.full_address || f?.properties?.place_formatted || ''),
                        point: {
                            lat: Number(f?.geometry?.coordinates?.[1]),
                            lng: Number(f?.geometry?.coordinates?.[0]),
                        },
                    })),
                });
            }
        }
        catch {
            clearTimeout(tid);
        }
    }
    return res.json({ results: [] });
});
