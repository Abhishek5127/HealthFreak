"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.SentenceTTSBuffer = exports.SarvamService = void 0;
exports.stripFormulaicOpener = stripFormulaicOpener;
const ws_1 = __importDefault(require("ws"));
const index_js_1 = require("../config/index.js");
const openerBudget_js_1 = require("../coach/style/openerBudget.js");
const promptFragments_js_1 = require("../coach/promptFragments.js");
function stripFormulaicOpener(text, userName) {
    if (!text)
        return '';
    const det = (0, openerBudget_js_1.detectLeadingOpener)(text, userName);
    return det.hasOpener ? det.remainingText : text.trim();
}
const SARVAM_TTS_WS_ENDPOINT = 'wss://api.sarvam.ai/text-to-speech/ws';
const WARM_WS_IDLE_TIMEOUT_MS = 45_000;
const WARM_WS_KEEPALIVE_MS = 22_000;
/**
 * Manages persistent warm WebSocket connections for Sarvam Bulbul TTS.
 * - Normal sequential turns reuse an idle socket cleanly (~0ms handshake).
 * - On barge-in / abort, the active socket is terminated immediately (never reused)
 *   and a fresh standby socket is pre-warmed for the next response.
 */
class SarvamTtsWsPool {
    static standby = new Map();
    static inflightWarmups = new Set();
    static resolveSpeakerForModel(model, speaker) {
        const requested = (speaker || index_js_1.config.sarvam?.speaker || 'shubh').trim();
        if (model === 'bulbul:v4-flash') {
            // Verified against live Bulbul v4 Flash API: bare 'shubh' fails with 422;
            // use explicit v4 persona IDs starting with 'shubh_enhi_ads' (user A/B default).
            if (!requested || requested.toLowerCase() === 'shubh') {
                return process.env.SARVAM_V4_SPEAKER || 'shubh_enhi_ads';
            }
            return requested;
        }
        return requested || 'shubh';
    }
    static makeKey(model, speaker) {
        return `${model}::${speaker}`;
    }
    static prewarm(apiKey, model, speaker) {
        const key = this.makeKey(model, speaker);
        if (this.standby.has(key) || this.inflightWarmups.has(key))
            return;
        this.inflightWarmups.add(key);
        this.connectConfiguredSocket(apiKey, model, speaker)
            .then((ws) => {
            this.inflightWarmups.delete(key);
            if (this.standby.has(key) || ws.readyState !== ws_1.default.OPEN) {
                try {
                    ws.terminate();
                }
                catch { }
                return;
            }
            const entry = this.wrapStandby(ws, model, speaker);
            this.standby.set(key, entry);
        })
            .catch(() => {
            this.inflightWarmups.delete(key);
        });
    }
    static wrapStandby(ws, model, speaker) {
        const key = this.makeKey(model, speaker);
        const keepaliveTimer = setInterval(() => {
            const current = this.standby.get(key);
            if (!current || current.ws !== ws || ws.readyState !== ws_1.default.OPEN) {
                clearInterval(keepaliveTimer);
                return;
            }
            if (Date.now() - current.createdAt > WARM_WS_IDLE_TIMEOUT_MS) {
                this.discardEntry(key, current);
                return;
            }
            try {
                ws.send(JSON.stringify({ type: 'ping' }));
            }
            catch {
                this.discardEntry(key, current);
            }
        }, WARM_WS_KEEPALIVE_MS);
        if (typeof keepaliveTimer.unref === 'function') {
            keepaliveTimer.unref();
        }
        const onCloseCleanup = () => {
            clearInterval(keepaliveTimer);
            if (this.standby.get(key)?.ws === ws) {
                this.standby.delete(key);
            }
        };
        const onErrorCleanup = () => {
            clearInterval(keepaliveTimer);
            if (this.standby.get(key)?.ws === ws) {
                this.standby.delete(key);
            }
        };
        const entry = {
            ws,
            model,
            speaker,
            createdAt: Date.now(),
            keepaliveTimer,
            onCloseCleanup,
            onErrorCleanup,
        };
        ws.once('close', onCloseCleanup);
        ws.once('error', onErrorCleanup);
        return entry;
    }
    static discardEntry(key, entry) {
        clearInterval(entry.keepaliveTimer);
        entry.ws.removeListener('close', entry.onCloseCleanup);
        entry.ws.removeListener('error', entry.onErrorCleanup);
        if (this.standby.get(key) === entry) {
            this.standby.delete(key);
        }
        try {
            entry.ws.terminate();
        }
        catch { }
    }
    static connectConfiguredSocket(apiKey, model, speaker, timeoutMs = 5000) {
        const wsUrl = `${SARVAM_TTS_WS_ENDPOINT}?model=${encodeURIComponent(model)}&send_completion_event=true`;
        return new Promise((resolve, reject) => {
            const ws = new ws_1.default(wsUrl, {
                headers: {
                    'Api-Subscription-Key': apiKey,
                },
            });
            const timer = setTimeout(() => {
                try {
                    ws.terminate();
                }
                catch { }
                reject(new Error(`Sarvam TTS WS connect timeout (${model})`));
            }, timeoutMs);
            ws.once('open', () => {
                clearTimeout(timer);
                const cfgData = {
                    target_language_code: 'hi-IN',
                    speaker,
                    pace: 1.0,
                    speech_sample_rate: 22050,
                    output_audio_codec: 'mp3',
                    min_buffer_size: 30,
                    max_chunk_length: 150,
                };
                if (model === 'bulbul:v4-flash') {
                    cfgData.pitch = 0.0;
                    cfgData.loudness = 1.0;
                    cfgData.enable_preprocessing = true;
                }
                try {
                    ws.send(JSON.stringify({ type: 'config', data: cfgData }));
                    resolve(ws);
                }
                catch (err) {
                    try {
                        ws.terminate();
                    }
                    catch { }
                    reject(err);
                }
            });
            ws.once('error', (err) => {
                clearTimeout(timer);
                try {
                    ws.terminate();
                }
                catch { }
                reject(err);
            });
        });
    }
    static async acquire(apiKey, model, speaker) {
        const key = this.makeKey(model, speaker);
        const existing = this.standby.get(key);
        if (existing) {
            this.standby.delete(key);
            clearInterval(existing.keepaliveTimer);
            existing.ws.removeListener('close', existing.onCloseCleanup);
            existing.ws.removeListener('error', existing.onErrorCleanup);
            if (existing.ws.readyState === ws_1.default.OPEN) {
                return { ws: existing.ws, connectionLatencyMs: 0, usedWarmSocket: true };
            }
            try {
                existing.ws.terminate();
            }
            catch { }
        }
        const t0 = Date.now();
        const ws = await this.connectConfiguredSocket(apiKey, model, speaker);
        return { ws, connectionLatencyMs: Date.now() - t0, usedWarmSocket: false };
    }
    static releaseClean(ws, apiKey, model, speaker) {
        const key = this.makeKey(model, speaker);
        if (ws.readyState !== ws_1.default.OPEN || this.standby.has(key)) {
            try {
                ws.close();
            }
            catch { }
            return;
        }
        const entry = this.wrapStandby(ws, model, speaker);
        this.standby.set(key, entry);
    }
    static closeImmediately(ws, apiKey, model, speaker) {
        try {
            ws.removeAllListeners('message');
            ws.terminate();
        }
        catch { }
        // Pre-warm a fresh socket asynchronously so the next response after barge-in has zero handshake overhead
        this.prewarm(apiKey, model, speaker);
    }
}
class SarvamService {
    static getApiKey() {
        return (process.env.SARVAM_API_KEY || index_js_1.config.sarvam?.apiKey || '').trim();
    }
    static isConfigured() {
        return !!this.getApiKey();
    }
    /**
     * Transcribes Indian spoken audio (Hindi, English, Hinglish) using Sarvam AI Saaras v3.
     */
    static async transcribeAudio(audioBuffer, mimeType = 'audio/wav') {
        const apiKey = this.getApiKey();
        if (!apiKey || !audioBuffer || audioBuffer.length === 0)
            return '';
        try {
            const cleanMime = (mimeType || 'audio/wav').split(';')[0].trim().toLowerCase();
            let extension = 'audio.wav';
            if (cleanMime.includes('webm')) {
                extension = 'audio.webm';
            }
            else if (cleanMime.includes('mp4') || cleanMime.includes('m4a')) {
                extension = 'audio.m4a';
            }
            else if (cleanMime.includes('mpeg') || cleanMime.includes('mp3')) {
                extension = 'audio.mp3';
            }
            else if (cleanMime.includes('ogg') || cleanMime.includes('opus')) {
                extension = 'audio.ogg';
            }
            else if (cleanMime.includes('aac')) {
                extension = 'audio.aac';
            }
            const form = new FormData();
            form.append('file', new Blob([audioBuffer], { type: cleanMime }), extension);
            form.append('model', 'saaras:v3');
            form.append('language_code', 'hi-IN');
            form.append('mode', 'codemix');
            const response = await fetch('https://api.sarvam.ai/speech-to-text', {
                method: 'POST',
                headers: {
                    'api-subscription-key': apiKey,
                },
                body: form,
            });
            if (!response.ok) {
                const errText = await response.text();
                console.warn(`[SarvamService] STT error (${response.status}):`, errText);
                return '';
            }
            const data = await response.json();
            return (data?.transcript || '').trim();
        }
        catch (err) {
            console.warn('[SarvamService] STT exception:', err?.message || err);
            return '';
        }
    }
    /**
     * Normalizes raw LLM output text for clean, natural phonetic pronunciation by Sarvam Bulbul TTS.
     * Strips markdown, expands measurement units and ranges into spoken words.
     */
    static normalizeForSpokenTTS(raw) {
        if (!raw)
            return '';
        return raw
            // Remove prefixes like "Coach Mack: " or "Assistant: "
            .replace(/^(Coach\s*Mack|Coach\s*Alex|Mack|Alex|Coach|Assistant):\s*/gi, '')
            // Remove markdown asterisks, hashes, backticks, tildes, brackets
            .replace(/[*_#`~[\]]/g, '')
            // Convert number ranges (e.g. "10-12" or "10 - 12") to "10 to 12"
            .replace(/(\d+)\s*[-–—]\s*(\d+)/g, '$1 to $2')
            // Expand common units to natural spoken forms
            .replace(/(\d+)\s*g\b/gi, '$1 grams')
            .replace(/(\d+)\s*kg\b/gi, '$1 kilograms')
            .replace(/(\d+)\s*ml\b/gi, '$1 milliliters')
            .replace(/(\d+)\s*km\b/gi, '$1 kilometers')
            .replace(/(\d+)\s*kcal\b/gi, '$1 calories')
            .replace(/(\d+)\s*min\b/gi, '$1 minutes')
            .replace(/(\d+)\s*sec\b/gi, '$1 seconds')
            // Clean duplicate whitespace and orphan punctuation
            .replace(/\s+/g, ' ')
            .trim();
    }
    /**
     * Generates a conversational Hinglish reply using Sarvam AI's 105B Conversations model.
     */
    static async generateChatReply(params) {
        const apiKey = this.getApiKey();
        if (!apiKey)
            return null;
        const { message, userName = 'friend', conditions = [], memorySnippet = '', activitySnippet = '', synthesizeVoice = true, sessionId, history, hasWorkoutCard = false, contextPack, pastSessionNotes, openLoops, labReportsSummary, exerciseCatalog, wrapUpRequired, uiCardMode, customStyleRule, extraDirective, channel = 'chat', } = params;
        const sessionKey = sessionId || 'default';
        const state = openerBudget_js_1.OpenerBudget.getState(sessionKey);
        const openerAllowed = openerBudget_js_1.OpenerBudget.isOpenerAllowed(sessionKey);
        const recentOpeners = state.lastOpenerUsed ? `"${state.lastOpenerUsed}"` : 'none';
        const cleanHistory = history && history.length > 0
            ? openerBudget_js_1.OpenerBudget.sanitizeHistory(history.slice(-10), userName)
                .map((h) => ({
                role: h.role === 'coach' ? 'assistant' : h.role,
                content: (h.content || h.text || '').trim(),
            }))
                .filter((h) => h.content.length > 0)
            : [];
        const lastUserEntry = [...cleanHistory].reverse().find((h) => h.role === 'user');
        const lastUserTurn = lastUserEntry?.content;
        const packInput = contextPack
            ? promptFragments_js_1.PromptFragmentsBuilder.fromCoachContextPack(contextPack, {
                pastSessionNotes,
                openLoops,
                labReportsSummary,
                exerciseCatalog,
                wrapUpRequired,
                lastUserTurn,
                conditions,
            })
            : {
                profile: {
                    first_name: userName && userName.toLowerCase() !== 'friend' ? userName : undefined,
                    primary_goal: 'general_wellness',
                    conditions,
                    allergies: [],
                },
                past_session_notes: pastSessionNotes,
                open_loops: openLoops,
                lab_reports_summary: labReportsSummary,
                exercise_catalog: exerciseCatalog,
                wrap_up_required: wrapUpRequired,
                last_user_turn: lastUserTurn,
            };
        const legacyNotes = !contextPack
            ? [memorySnippet?.trim(), activitySnippet?.trim()].filter(Boolean).join('\n')
            : '';
        const combinedDirective = [extraDirective?.trim(), legacyNotes].filter(Boolean).join('\n\n') || undefined;
        const systemPrompt = promptFragments_js_1.PromptFragmentsBuilder.buildSharedPrompt(packInput, {
            channel,
            lang: packInput.profile.language || 'hinglish',
            userMessage: message,
            openerAllowed,
            recentOpener: recentOpeners,
            hasWorkoutCard,
            uiCardMode,
            customStyleRule,
            extraDirective: combinedDirective,
            exerciseCatalog,
        });
        const isWeeklySummary = (0, promptFragments_js_1.isWeeklySummaryRequest)(message);
        try {
            const response = await fetch('https://api.sarvam.ai/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'api-subscription-key': apiKey,
                },
                body: JSON.stringify({
                    model: index_js_1.config.sarvam?.chatModel || 'sarvam-105b-conversations',
                    messages: [
                        { role: 'system', content: systemPrompt },
                        ...cleanHistory,
                        { role: 'user', content: message },
                    ],
                    temperature: 0.6,
                    max_tokens: hasWorkoutCard || Boolean(uiCardMode) ? 65 : isWeeklySummary ? 260 : 180,
                }),
            });
            if (!response.ok) {
                const errText = await response.text();
                console.warn(`[SarvamService] Chat error (status ${response.status}):`, errText);
                return null;
            }
            const data = await response.json();
            const rawReply = data?.choices?.[0]?.message?.content?.trim();
            if (!rawReply)
                return null;
            const normalizedReply = this.normalizeForSpokenTTS(rawReply);
            const processed = openerBudget_js_1.OpenerBudget.processReply({
                sessionId: sessionKey,
                text: normalizedReply,
                userName,
                path: channel === 'voice' ? '/audio-turn' : '/chat',
                lang: 'hi',
            });
            const maxSentences = isWeeklySummary ? promptFragments_js_1.MAX_SUMMARY_SENTENCES : promptFragments_js_1.MAX_COACH_SENTENCES;
            const cleanReply = promptFragments_js_1.SentenceLimiter.limitSentences(processed.cleanedText, maxSentences);
            const suggestions = this.generateSuggestions(message);
            let audioBase64;
            if (synthesizeVoice) {
                audioBase64 = await this.synthesizeSpeech(cleanReply);
            }
            return {
                text: cleanReply,
                suggestions,
                audioBase64,
            };
        }
        catch (err) {
            console.warn('[SarvamService] Chat completion exception:', err?.message || err);
            return null;
        }
    }
    /**
     * Direct JSON-mode chat completion via Sarvam without TTS normalization, SentenceLimiter, or persona overrides.
     */
    static async generateStructuredJson(systemPrompt, userPrompt) {
        const apiKey = this.getApiKey();
        if (!apiKey)
            return null;
        try {
            const response = await fetch('https://api.sarvam.ai/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'api-subscription-key': apiKey,
                },
                body: JSON.stringify({
                    model: index_js_1.config.sarvam?.chatModel || 'sarvam-105b-conversations',
                    messages: [
                        { role: 'system', content: systemPrompt },
                        { role: 'user', content: userPrompt },
                    ],
                    temperature: 0.1,
                    max_tokens: 600,
                }),
            });
            if (!response.ok) {
                const errText = await response.text();
                console.warn(`[SarvamService] Structured JSON error (${response.status}):`, errText);
                return null;
            }
            const data = await response.json();
            return data?.choices?.[0]?.message?.content?.trim() || null;
        }
        catch (err) {
            console.warn('[SarvamService] Structured JSON exception:', err?.message || err);
            return null;
        }
    }
    /**
     * Genuine Server-Sent Events (SSE) streaming chat completion with Sarvam 105B Conversations.
     */
    static async streamChatCompletion(params) {
        const apiKey = this.getApiKey();
        if (!apiKey)
            throw new Error('Sarvam API key not configured');
        const localAbort = new AbortController();
        const onParentAbort = () => localAbort.abort();
        if (params.abortSignal) {
            if (params.abortSignal.aborted) {
                localAbort.abort();
            }
            else {
                params.abortSignal.addEventListener('abort', onParentAbort, { once: true });
            }
        }
        const firstTokenTimeoutMs = params.firstTokenTimeoutMs ?? 4500;
        let firstTokenTimer = setTimeout(() => {
            if (!localAbort.signal.aborted) {
                localAbort.abort(new Error(`Sarvam first-token timeout (${firstTokenTimeoutMs}ms)`));
            }
        }, firstTokenTimeoutMs);
        try {
            const response = await fetch('https://api.sarvam.ai/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'api-subscription-key': apiKey,
                },
                body: JSON.stringify({
                    model: index_js_1.config.sarvam?.chatModel || 'sarvam-105b-conversations',
                    messages: params.messages,
                    temperature: 0.6,
                    max_tokens: params.maxTokens || 320,
                    stream: true,
                }),
                signal: localAbort.signal,
            });
            if (!response.ok) {
                const errText = await response.text();
                throw new Error(`Sarvam streaming error (${response.status}): ${errText}`);
            }
            if (!response.body) {
                throw new Error('Sarvam streaming response body is empty');
            }
            const reader = response.body.getReader();
            const decoder = new TextDecoder('utf-8');
            let fullText = '';
            let buffer = '';
            try {
                while (true) {
                    if (localAbort.signal.aborted) {
                        await reader.cancel();
                        break;
                    }
                    const { done, value } = await reader.read();
                    if (done)
                        break;
                    buffer += decoder.decode(value, { stream: true });
                    const lines = buffer.split('\n');
                    buffer = lines.pop() || '';
                    for (const line of lines) {
                        const trimmed = line.trim();
                        if (!trimmed || !trimmed.startsWith('data:'))
                            continue;
                        const dataPayload = trimmed.slice(5).trim();
                        if (dataPayload === '[DONE]')
                            continue;
                        try {
                            const parsed = JSON.parse(dataPayload);
                            const delta = parsed.choices?.[0]?.delta?.content || '';
                            if (delta) {
                                if (firstTokenTimer) {
                                    clearTimeout(firstTokenTimer);
                                    firstTokenTimer = null;
                                }
                                fullText += delta;
                                params.onToken(delta);
                            }
                        }
                        catch {
                            // Partial JSON chunk, will be resolved with next line
                        }
                    }
                }
            }
            finally {
                reader.releaseLock();
            }
            if (localAbort.signal.aborted && !params.abortSignal?.aborted && !fullText) {
                throw new Error(`Sarvam first-token timeout (${firstTokenTimeoutMs}ms)`);
            }
            return fullText;
        }
        finally {
            if (firstTokenTimer) {
                clearTimeout(firstTokenTimer);
                firstTokenTimer = null;
            }
            if (params.abortSignal) {
                params.abortSignal.removeEventListener('abort', onParentAbort);
            }
        }
    }
    /**
     * Streams one utterance/sentence over a persistent Bulbul WebSocket connection
     * (retaining bulbul:v3 + shubh by default; supports verified bulbul:v4-flash on /text-to-speech/ws).
     * Closes the active WebSocket immediately if abortSignal aborts (barge-in safety).
     */
    static async synthesizeSpeechWs(text, options) {
        const apiKey = this.getApiKey();
        if (!apiKey || !text || !text.trim())
            return undefined;
        if (options?.abortSignal?.aborted)
            return undefined;
        const spokenText = this.normalizeForSpokenTTS(text);
        if (!spokenText)
            return undefined;
        const model = options?.model || index_js_1.config.sarvam?.ttsModel || 'bulbul:v3';
        const speaker = SarvamTtsWsPool.resolveSpeakerForModel(model, options?.speaker);
        const timeoutMs = options?.timeoutMs ?? 8000;
        try {
            const { ws, connectionLatencyMs, usedWarmSocket } = await SarvamTtsWsPool.acquire(apiKey, model, speaker);
            if (options?.abortSignal?.aborted) {
                SarvamTtsWsPool.closeImmediately(ws, apiKey, model, speaker);
                return undefined;
            }
            const synthStart = Date.now();
            return await new Promise((resolve, reject) => {
                const audioBuffers = [];
                let ttfaMs = null;
                let settled = false;
                const finish = (cb) => {
                    if (settled)
                        return;
                    settled = true;
                    clearTimeout(timer);
                    if (options?.abortSignal) {
                        options.abortSignal.removeEventListener('abort', onAbort);
                    }
                    ws.removeListener('message', onMessage);
                    ws.removeListener('error', onError);
                    ws.removeListener('close', onClose);
                    cb();
                };
                const onAbort = () => {
                    SarvamTtsWsPool.closeImmediately(ws, apiKey, model, speaker);
                    finish(() => resolve(undefined));
                };
                const timer = setTimeout(() => {
                    SarvamTtsWsPool.closeImmediately(ws, apiKey, model, speaker);
                    finish(() => reject(new Error(`Sarvam WS TTS timeout (${model})`)));
                }, timeoutMs);
                const onMessage = (raw) => {
                    try {
                        const payload = JSON.parse(raw.toString());
                        if (payload?.type === 'audio' && payload?.data?.audio) {
                            if (ttfaMs === null) {
                                ttfaMs = Date.now() - synthStart;
                            }
                            audioBuffers.push(Buffer.from(payload.data.audio, 'base64'));
                        }
                        else if (payload?.type === 'event' && payload?.data?.event_type === 'final') {
                            const totalMs = Date.now() - synthStart;
                            const combined = Buffer.concat(audioBuffers);
                            SarvamTtsWsPool.releaseClean(ws, apiKey, model, speaker);
                            // Pre-warm backup socket asynchronously if needed in multi-sentence turns
                            finish(() => resolve(combined.length > 0
                                ? {
                                    audioBase64: combined.toString('base64'),
                                    mimeType: 'audio/mp3',
                                    ttfaMs: ttfaMs ?? totalMs,
                                    connectionLatencyMs,
                                    totalMs,
                                    usedWarmSocket,
                                }
                                : undefined));
                        }
                        else if (payload?.type === 'error') {
                            const errMsg = payload?.data?.message || JSON.stringify(payload);
                            SarvamTtsWsPool.closeImmediately(ws, apiKey, model, speaker);
                            finish(() => reject(new Error(`Sarvam WS TTS error: ${errMsg}`)));
                        }
                    }
                    catch (parseErr) {
                        SarvamTtsWsPool.closeImmediately(ws, apiKey, model, speaker);
                        finish(() => reject(parseErr));
                    }
                };
                const onError = (err) => {
                    SarvamTtsWsPool.closeImmediately(ws, apiKey, model, speaker);
                    finish(() => reject(err));
                };
                const onClose = () => {
                    if (!settled) {
                        SarvamTtsWsPool.prewarm(apiKey, model, speaker);
                        finish(() => reject(new Error('Sarvam WS TTS socket closed before final event')));
                    }
                };
                if (options?.abortSignal) {
                    options.abortSignal.addEventListener('abort', onAbort, { once: true });
                }
                ws.on('message', onMessage);
                ws.on('error', onError);
                ws.on('close', onClose);
                ws.send(JSON.stringify({ type: 'text', data: { text: spokenText } }));
                ws.send(JSON.stringify({ type: 'flush' }));
            });
        }
        catch (err) {
            if (options?.abortSignal?.aborted)
                return undefined;
            console.warn(`[SarvamService] WS TTS (${model}) fallback notice:`, err?.message || err);
            const restStart = Date.now();
            const restAudio = await this.synthesizeSpeech(text, options?.speaker);
            if (!restAudio || options?.abortSignal?.aborted)
                return undefined;
            const totalMs = Date.now() - restStart;
            return {
                audioBase64: restAudio,
                mimeType: 'audio/wav',
                ttfaMs: totalMs,
                connectionLatencyMs: 0,
                totalMs,
                usedWarmSocket: false,
            };
        }
    }
    static lastChatPrewarmAt = 0;
    static prewarmTtsSocket(speaker = 'shubh', model) {
        const apiKey = this.getApiKey();
        if (!apiKey)
            return;
        const resolvedModel = model || index_js_1.config.sarvam?.ttsModel || 'bulbul:v3';
        const resolvedSpeaker = SarvamTtsWsPool.resolveSpeakerForModel(resolvedModel, speaker);
        SarvamTtsWsPool.prewarm(apiKey, resolvedModel, resolvedSpeaker);
    }
    /**
     * Non-blocking TLS/HTTP connection warm-up for Sarvam Chat Completions so Turn 1 avoids cold handshake delay.
     */
    static prewarmChatConnection() {
        const apiKey = this.getApiKey();
        if (!apiKey)
            return;
        const now = Date.now();
        if (now - this.lastChatPrewarmAt < 45000)
            return;
        this.lastChatPrewarmAt = now;
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 4000);
        fetch('https://api.sarvam.ai/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'api-subscription-key': apiKey,
            },
            body: JSON.stringify({
                model: index_js_1.config.sarvam?.chatModel || 'sarvam-105b-conversations',
                messages: [{ role: 'user', content: 'ok' }],
                max_tokens: 1,
                temperature: 0,
            }),
            signal: ctrl.signal,
        })
            .then(() => clearTimeout(timer))
            .catch(() => clearTimeout(timer));
    }
    /**
     * Synthesizes audio using Sarvam AI Bulbul neural TTS (single consistent identity: Shubh).
     */
    static async synthesizeSpeech(text, speaker) {
        const apiKey = this.getApiKey();
        if (!apiKey || !text || !text.trim())
            return undefined;
        const spokenText = this.normalizeForSpokenTTS(text);
        if (!spokenText)
            return undefined;
        try {
            const response = await fetch('https://api.sarvam.ai/text-to-speech', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'api-subscription-key': apiKey,
                },
                body: JSON.stringify({
                    inputs: [spokenText],
                    target_language_code: 'hi-IN',
                    speaker: speaker || index_js_1.config.sarvam?.speaker || 'shubh',
                    pitch: 0,
                    pace: 1.0,
                    loudness: 1.5,
                    speech_sample_rate: 22050,
                    enable_preprocessing: true,
                    model: index_js_1.config.sarvam?.ttsModel || 'bulbul:v3',
                }),
            });
            if (!response.ok) {
                const errText = await response.text();
                console.warn(`[SarvamService] TTS error (${response.status}):`, errText);
                return undefined;
            }
            const data = await response.json();
            if (data?.audios && Array.isArray(data.audios) && data.audios.length > 0) {
                return data.audios[0];
            }
        }
        catch (err) {
            console.warn('[SarvamService] TTS synthesis exception:', err?.message || err);
        }
        return undefined;
    }
    /**
     * Generates contextual follow-up chips based on user query topic.
     */
    static generateSuggestions(message) {
        const lower = message.toLowerCase();
        if (lower.includes('knee') || lower.includes('pain') || lower.includes('dard')) {
            return ['Gentle leg stretch', 'Rest day routine', 'Log pain severity'];
        }
        if (lower.includes('dinner') || lower.includes('khana') || lower.includes('diet') || lower.includes('eat')) {
            return ['High protein dinner', 'Low carb ideas', 'Log my dinner'];
        }
        if (lower.includes('workout') || lower.includes('exercise') || lower.includes('gym')) {
            return ['20 min brisk walk', 'Mobility routine', 'Log workout'];
        }
        if (lower.includes('sleep') || lower.includes('tired') || lower.includes('thak')) {
            return ['Sleep meditation', 'Set wake-up goal', 'Log bedtime'];
        }
        return ['Check my workout plan', 'Log today meal', 'Hydration target'];
    }
}
exports.SarvamService = SarvamService;
/**
 * Sentence-aware TTS Buffer.
 * Collects incoming tokens and splits along natural punctuation boundaries (6-12 words).
 * Dispatches each complete sentence to Bulbul TTS immediately so chunk 0 plays with minimal TTFA.
 */
class SentenceTTSBuffer {
    buffer = '';
    sequence = 0;
    isFinished = false;
    pendingChain = Promise.resolve();
    onChunkReady;
    speaker;
    model;
    abortSignal;
    onFirstChunkMetrics;
    reportedFirstMetrics = false;
    constructor(onChunkReady, speaker = 'shubh', options) {
        this.onChunkReady = onChunkReady;
        this.speaker = speaker;
        this.model = options?.model;
        this.abortSignal = options?.abortSignal;
        this.onFirstChunkMetrics = options?.onFirstChunkMetrics;
    }
    /**
     * Feeds a newly arrived text token into the buffer.
     */
    addToken(token) {
        if (this.isFinished || this.abortSignal?.aborted)
            return;
        this.buffer += token;
        // Drain all complete natural sentence boundaries onto the sequential synthesis chain
        let sentence;
        while ((sentence = this.extractNextSentence()) !== null) {
            const targetSentence = sentence;
            this.pendingChain = this.pendingChain.then(() => this.synthesizeAndEmit(targetSentence));
        }
    }
    /**
     * Finalizes the buffer when LLM generation completes, synthesizing any remaining text.
     */
    async flush() {
        this.isFinished = true;
        const remaining = this.buffer.trim();
        this.buffer = '';
        if (remaining && !this.abortSignal?.aborted) {
            this.pendingChain = this.pendingChain.then(() => this.synthesizeAndEmit(remaining));
        }
        await this.pendingChain;
    }
    pendingEmitCount = 0;
    extractNextSentence() {
        // Natural punctuation boundaries: '.', '!', '?', '।', or newline
        const match = this.buffer.match(/^(.*?[.!?।\n])\s+/s);
        if (match) {
            const sentence = match[1].trim();
            this.buffer = this.buffer.slice(match[0].length);
            this.pendingEmitCount++;
            return sentence;
        }
        const words = this.buffer.trim().split(/\s+/).filter(Boolean);
        const commaMinWords = this.pendingEmitCount === 0 ? 4 : 6;
        if (words.length >= commaMinWords) {
            const commaMatch = this.buffer.match(/^(.*?[,;–—])\s+/s);
            if (commaMatch) {
                const sentence = commaMatch[1].trim();
                this.buffer = this.buffer.slice(commaMatch[0].length);
                this.pendingEmitCount++;
                return sentence;
            }
        }
        // For Chunk 0 only: flush after 7 complete words at a space boundary so TTFA starts immediately
        if (this.pendingEmitCount === 0 && words.length >= 8 && /\s$/.test(this.buffer)) {
            const splitIdx = this.buffer.lastIndexOf(' ', this.buffer.length - 1);
            if (splitIdx > 0) {
                const firstPhrase = this.buffer.slice(0, splitIdx).trim();
                this.buffer = this.buffer.slice(splitIdx + 1);
                this.pendingEmitCount++;
                return firstPhrase;
            }
        }
        return null;
    }
    async synthesizeAndEmit(text) {
        if (this.abortSignal?.aborted)
            return;
        const currentSeq = this.sequence++;
        const normalized = SarvamService.normalizeForSpokenTTS(text);
        if (!normalized)
            return;
        try {
            const wsResult = await SarvamService.synthesizeSpeechWs(normalized, {
                speaker: this.speaker,
                model: this.model,
                abortSignal: this.abortSignal,
            });
            if (this.abortSignal?.aborted)
                return;
            if (wsResult && !this.reportedFirstMetrics) {
                this.reportedFirstMetrics = true;
                this.onFirstChunkMetrics?.({
                    ttsConnectionMs: wsResult.connectionLatencyMs,
                    ttsFirstAudioMs: wsResult.ttfaMs,
                    usedWarmSocket: wsResult.usedWarmSocket,
                    ttsTotalMs: wsResult.totalMs,
                });
            }
            this.onChunkReady({
                sequence: currentSeq,
                text: normalized,
                audioBase64: wsResult?.audioBase64,
                mimeType: wsResult?.mimeType || 'audio/mp3',
                sampleRate: 22050,
            });
        }
        catch (err) {
            if (this.abortSignal?.aborted)
                return;
            console.warn(`[SentenceTTSBuffer] Chunk ${currentSeq} synthesis failed:`, err?.message || err);
            // Emit text chunk even if voice synthesis fails
            this.onChunkReady({
                sequence: currentSeq,
                text: normalized,
                mimeType: 'audio/mp3',
                sampleRate: 22050,
            });
        }
    }
}
exports.SentenceTTSBuffer = SentenceTTSBuffer;
