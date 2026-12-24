from __future__ import annotations

import asyncio
import base64
import json
import logging
import os
import time
from dataclasses import dataclass
from typing import Optional

import aiohttp
from livekit.agents import (
    APIConnectionError,
    APIConnectOptions,
    APIStatusError,
    DEFAULT_API_CONNECT_OPTIONS,
    tokenize,
    tts,
    utils,
)

logger = logging.getLogger("HealthFreakVoiceAgent.BulbulV4FlashTTS")

OFFICIAL_SARVAM_TTS_WS_URL = "wss://api.sarvam.ai/text-to-speech/ws"
DEFAULT_V4_SPEAKER = "shubh_enhi_companion"
V4_ALLOWED_SAMPLE_RATES = (8000, 16000, 22050, 24000)


def _strip_wav_riff_header(raw: bytes) -> bytes:
    """Strip any WAV RIFF header if returned before linear16 PCM samples."""
    if len(raw) >= 12 and raw[:4] == b"RIFF" and raw[8:12] == b"WAVE":
        data_idx = raw.find(b"data", 12, min(len(raw), 128))
        if data_idx != -1 and data_idx + 8 <= len(raw):
            return raw[data_idx + 8 :]
        if len(raw) > 44:
            return raw[44:]
    return raw


def normalize_sarvam_tts_lang(lang: Optional[str]) -> str:
    low = (lang or "").strip().lower()
    if low in ("en", "en-in", "en-us", "english"):
        return "en-IN"
    return "hi-IN"


def resolve_bulbul_v4_speaker(speaker: Optional[str]) -> str:
    """Resolve bare 'shubh' or empty speaker to a verified bulbul:v4-flash persona speaker."""
    clean = (speaker or "").strip()
    if not clean or clean.lower() == "shubh":
        return os.getenv("SARVAM_V4_SPEAKER", DEFAULT_V4_SPEAKER)
    return clean


@dataclass
class _V4Opts:
    api_key: str
    target_language_code: str = "hi-IN"
    model: str = "bulbul:v4-flash"
    speaker: str = DEFAULT_V4_SPEAKER
    speech_sample_rate: int = 24000
    pace: float = 1.0
    pitch: float = 0.0
    loudness: float = 1.0
    temperature: float = 0.6
    enable_preprocessing: bool = True
    output_audio_codec: str = "linear16"
    output_audio_bitrate: str = "128k"
    min_buffer_size: int = 30
    max_chunk_length: int = 150
    ws_url: str = OFFICIAL_SARVAM_TTS_WS_URL


class BulbulV4FlashTTS(tts.TTS):
    """
    Custom LiveKit TTS plugin adapter for Sarvam `bulbul:v4-flash` over the official
    `/text-to-speech/ws?model=bulbul:v4-flash` WebSocket endpoint (not `/ws/v2`).

    Implements strict barge-in isolation:
    - Reuses clean idle sockets when a previous response finished (`final` event received).
    - Immediately closes and discards the active socket when interrupted (`CancelledError`/error)
      and pre-warms a clean replacement socket for the next turn.
    """

    def __init__(
        self,
        *,
        target_language_code: str = "hi-IN",
        speaker: Optional[str] = None,
        speech_sample_rate: int = 24000,
        pace: float = 1.0,
        pitch: float = 0.0,
        loudness: float = 1.0,
        temperature: float = 0.6,
        enable_preprocessing: bool = True,
        output_audio_codec: str = "linear16",
        min_buffer_size: int = 30,
        max_chunk_length: int = 150,
        api_key: Optional[str] = None,
        ws_url: str = OFFICIAL_SARVAM_TTS_WS_URL,
        http_session: Optional[aiohttp.ClientSession] = None,
    ) -> None:
        if speech_sample_rate not in V4_ALLOWED_SAMPLE_RATES:
            raise ValueError(
                f"bulbul:v4-flash streaming supports sample_rate in {V4_ALLOWED_SAMPLE_RATES}, got {speech_sample_rate}"
            )
        resolved_key = api_key or os.environ.get("SARVAM_API_KEY")
        if not resolved_key:
            raise ValueError("SARVAM_API_KEY is required for BulbulV4FlashTTS")

        super().__init__(
            capabilities=tts.TTSCapabilities(streaming=True),
            sample_rate=speech_sample_rate,
            num_channels=1,
        )

        norm_codec = (output_audio_codec or "linear16").strip().lower()
        if norm_codec not in ("linear16", "mp3", "pcm", "wav", "opus"):
            norm_codec = "linear16"

        self._opts = _V4Opts(
            api_key=resolved_key,
            target_language_code=target_language_code,
            speaker=resolve_bulbul_v4_speaker(speaker),
            speech_sample_rate=speech_sample_rate,
            pace=pace,
            pitch=max(-0.5, min(0.5, pitch)),
            loudness=max(0.1, min(2.5, loudness)),
            temperature=max(0.01, min(1.0, temperature)),
            enable_preprocessing=enable_preprocessing,
            output_audio_codec=norm_codec,
            min_buffer_size=max(30, min(200, min_buffer_size)),
            max_chunk_length=max(50, min(500, max_chunk_length)),
            ws_url=ws_url.rstrip("/"),
        )
        self._session = http_session
        self._owns_session = http_session is None
        self._standby_ws: Optional[aiohttp.ClientWebSocketResponse] = None
        self._standby_created_at: float = 0.0
        self._standby_lock = asyncio.Lock()
        self._prewarm_task: Optional[asyncio.Task[None]] = None
        self._keepalive_task: Optional[asyncio.Task[None]] = None
        self._closing = False

    @property
    def model(self) -> str:
        return self._opts.model

    @property
    def provider(self) -> str:
        return "Sarvam-Custom-V4Flash"

    def _ensure_session(self) -> aiohttp.ClientSession:
        if self._session is None or self._session.closed:
            try:
                self._session = utils.http_context.http_session()
                self._owns_session = False
            except RuntimeError:
                self._session = aiohttp.ClientSession()
                self._owns_session = True
        return self._session

    async def _connect_configured_ws(self, timeout: float = 6.0) -> tuple[aiohttp.ClientWebSocketResponse, float, bool]:
        async with self._standby_lock:
            if (
                self._standby_ws is not None
                and not self._standby_ws.closed
                and (time.monotonic() - self._standby_created_at) < 40.0
            ):
                ws = self._standby_ws
                self._standby_ws = None
                return ws, 0.0, True
            if self._standby_ws is not None:
                try:
                    await self._standby_ws.close()
                except Exception:
                    pass
                self._standby_ws = None

        t0 = time.perf_counter()
        sess = self._ensure_session()
        ws_url = f"{self._opts.ws_url}?model={self._opts.model}&send_completion_event=true"
        ws = await asyncio.wait_for(
            sess.ws_connect(
                ws_url,
                headers={"Api-Subscription-Key": self._opts.api_key},
                heartbeat=20.0,
            ),
            timeout=timeout,
        )
        cfg_data = {
            "target_language_code": self._opts.target_language_code,
            "speaker": self._opts.speaker,
            "pace": self._opts.pace,
            "pitch": self._opts.pitch,
            "loudness": self._opts.loudness,
            "temperature": self._opts.temperature,
            "speech_sample_rate": self._opts.speech_sample_rate,
            "output_audio_codec": self._opts.output_audio_codec,
            "min_buffer_size": self._opts.min_buffer_size,
            "max_chunk_length": self._opts.max_chunk_length,
            "enable_preprocessing": self._opts.enable_preprocessing,
        }
        if self._opts.output_audio_codec != "linear16":
            cfg_data["output_audio_bitrate"] = self._opts.output_audio_bitrate
        cfg_msg = {"type": "config", "data": cfg_data}
        await ws.send_str(json.dumps(cfg_msg))
        conn_ms = (time.perf_counter() - t0) * 1000.0
        return ws, conn_ms, False

    async def _release_clean_ws(self, ws: aiohttp.ClientWebSocketResponse) -> None:
        if ws.closed:
            return
        async with self._standby_lock:
            if self._standby_ws is None or self._standby_ws.closed:
                self._standby_ws = ws
                self._standby_created_at = time.monotonic()
                return
        try:
            await ws.close()
        except Exception:
            pass

    async def _close_immediately(self, ws: aiohttp.ClientWebSocketResponse) -> None:
        try:
            await ws.close()
        except Exception:
            pass
        self.schedule_prewarm()

    def set_language(self, language_code: str) -> None:
        """Dynamically switch target_language_code and invalidate stale-language standby WS."""
        norm = normalize_sarvam_tts_lang(language_code)
        if norm == self._opts.target_language_code:
            return
        self._opts.target_language_code = norm
        stale_ws = self._standby_ws
        self._standby_ws = None
        if stale_ws is not None and not stale_ws.closed:
            try:
                loop = asyncio.get_running_loop()
                loop.create_task(stale_ws.close())
            except RuntimeError:
                pass
        self.schedule_prewarm()

    def prewarm(self) -> None:
        """Public prewarm hook called at LiveKit job start."""
        self.schedule_prewarm()

    def schedule_prewarm(self) -> None:
        if self._closing:
            return
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return
        if self._prewarm_task is None or self._prewarm_task.done():
            self._prewarm_task = loop.create_task(self._prewarm_standby())
        if self._keepalive_task is None or self._keepalive_task.done():
            self._keepalive_task = loop.create_task(self._keepalive_loop())

    async def _prewarm_standby(self) -> None:
        try:
            async with self._standby_lock:
                if self._standby_ws is not None and not self._standby_ws.closed:
                    return
            ws, _, reused = await self._connect_configured_ws()
            if not reused:
                await self._release_clean_ws(ws)
        except Exception:
            pass

    async def _keepalive_loop(self) -> None:
        """Keep the standby Sarvam WS warm and recycle before idle timeout."""
        try:
            while not self._closing:
                await asyncio.sleep(20.0)
                if self._closing:
                    break
                needs_refresh = False
                async with self._standby_lock:
                    ws = self._standby_ws
                    if ws is None or ws.closed or (time.monotonic() - self._standby_created_at) >= 35.0:
                        if ws is not None and not ws.closed:
                            try:
                                await ws.close()
                            except Exception:
                                pass
                        self._standby_ws = None
                        needs_refresh = True
                    else:
                        try:
                            await ws.ping()
                        except Exception:
                            self._standby_ws = None
                            needs_refresh = True
                if needs_refresh:
                    await self._prewarm_standby()
        except asyncio.CancelledError:
            return
        except Exception:
            return

    def synthesize(
        self,
        text: str,
        *,
        conn_options: APIConnectOptions = DEFAULT_API_CONNECT_OPTIONS,
    ) -> tts.ChunkedStream:
        return BulbulV4FlashChunkedStream(tts_instance=self, input_text=text, conn_options=conn_options)

    def stream(
        self,
        *,
        conn_options: APIConnectOptions = DEFAULT_API_CONNECT_OPTIONS,
    ) -> tts.SynthesizeStream:
        return BulbulV4FlashSynthesizeStream(tts_instance=self, conn_options=conn_options)

    async def aclose(self) -> None:
        self._closing = True
        if self._keepalive_task and not self._keepalive_task.done():
            self._keepalive_task.cancel()
        if self._prewarm_task and not self._prewarm_task.done():
            self._prewarm_task.cancel()
        async with self._standby_lock:
            if self._standby_ws is not None:
                try:
                    await self._standby_ws.close()
                except Exception:
                    pass
                self._standby_ws = None
        if self._owns_session and self._session and not self._session.closed:
            await self._session.close()


class BulbulV4FlashChunkedStream(tts.ChunkedStream):
    def __init__(self, *, tts_instance: BulbulV4FlashTTS, input_text: str, conn_options: APIConnectOptions) -> None:
        super().__init__(tts=tts_instance, input_text=input_text, conn_options=conn_options)
        self._v4 = tts_instance

    async def _run(self, output_emitter: tts.AudioEmitter) -> None:
        req_id = utils.shortuuid()
        is_pcm = self._v4._opts.output_audio_codec == "linear16"
        output_emitter.initialize(
            request_id=req_id,
            sample_rate=self._v4._opts.speech_sample_rate,
            num_channels=1,
            mime_type="audio/pcm" if is_pcm else "audio/mp3",
            frame_size_ms=20 if is_pcm else 50,
        )
        ws, _, _ = await self._v4._connect_configured_ws(timeout=self._conn_options.timeout)
        completed_cleanly = False
        first_chunk = True
        try:
            await ws.send_str(json.dumps({"type": "text", "data": {"text": self._input_text}}))
            await ws.send_str(json.dumps({"type": "flush"}))
            while True:
                msg = await ws.receive()
                if msg.type == aiohttp.WSMsgType.TEXT:
                    payload = json.loads(msg.data)
                    if payload.get("type") == "audio" and payload.get("data", {}).get("audio"):
                        raw_bytes = base64.b64decode(payload["data"]["audio"])
                        if is_pcm and first_chunk:
                            raw_bytes = _strip_wav_riff_header(raw_bytes)
                        first_chunk = False
                        if raw_bytes:
                            output_emitter.push(raw_bytes)
                    elif payload.get("type") == "event" and payload.get("data", {}).get("event_type") == "final":
                        completed_cleanly = True
                        break
                    elif payload.get("type") == "error":
                        raise APIStatusError(
                            message=str(payload.get("data", {}).get("message", payload)),
                            status_code=400,
                            request_id=req_id,
                            body=None,
                        )
                elif msg.type in (aiohttp.WSMsgType.CLOSE, aiohttp.WSMsgType.CLOSED, aiohttp.WSMsgType.ERROR):
                    break
            output_emitter.flush()
        finally:
            if completed_cleanly:
                await self._v4._release_clean_ws(ws)
            else:
                await self._v4._close_immediately(ws)


class BulbulV4FlashSynthesizeStream(tts.SynthesizeStream):
    def __init__(self, *, tts_instance: BulbulV4FlashTTS, conn_options: APIConnectOptions) -> None:
        super().__init__(tts=tts_instance, conn_options=conn_options)
        self._v4 = tts_instance

    async def _run(self, output_emitter: tts.AudioEmitter) -> None:
        request_id = utils.shortuuid()
        segment_id = utils.shortuuid()
        is_pcm = self._v4._opts.output_audio_codec == "linear16"
        output_emitter.initialize(
            request_id=request_id,
            sample_rate=self._v4._opts.speech_sample_rate,
            num_channels=1,
            mime_type="audio/pcm" if is_pcm else "audio/mp3",
            stream=True,
            frame_size_ms=20 if is_pcm else 50,
        )
        output_emitter.start_segment(segment_id=segment_id)

        ws, conn_ms, reused = await self._v4._connect_configured_ws(timeout=self._conn_options.timeout)
        completed_cleanly = False
        first_chunk_logged = False
        stream_started_at = time.perf_counter()
        sent_any_text = False

        async def _send_loop() -> None:
            nonlocal sent_any_text
            pending_buf = ""

            async def _flush_buf(force_flush: bool = False) -> None:
                nonlocal pending_buf, sent_any_text
                if pending_buf:
                    await ws.send_str(json.dumps({"type": "text", "data": {"text": pending_buf}}))
                    pending_buf = ""
                    sent_any_text = True
                if force_flush and sent_any_text:
                    await ws.send_str(json.dumps({"type": "flush"}))

            async for item in self._input_ch:
                if isinstance(item, str):
                    if not item:
                        continue
                    pending_buf += item
                    if len(pending_buf) >= 14 or item[-1] in (" ", ".", "!", "?", "।", ",", ";", "\n"):
                        await _flush_buf(force_flush=False)
                elif isinstance(item, self._FlushSentinel):
                    await _flush_buf(force_flush=False)

            # End of input: flush remaining text and tell Sarvam to finalize segment
            await _flush_buf(force_flush=True)

        async def _recv_loop() -> None:
            nonlocal completed_cleanly, first_chunk_logged
            while True:
                msg = await ws.receive()
                if msg.type == aiohttp.WSMsgType.TEXT:
                    payload = json.loads(msg.data)
                    ptype = payload.get("type")
                    if ptype == "audio" and payload.get("data", {}).get("audio"):
                        raw_bytes = base64.b64decode(payload["data"]["audio"])
                        if is_pcm and not first_chunk_logged:
                            raw_bytes = _strip_wav_riff_header(raw_bytes)
                        if not first_chunk_logged:
                            first_chunk_logged = True
                            ttfa = (time.perf_counter() - stream_started_at) * 1000.0
                            logger.debug(
                                f"BulbulV4Flash WS first audio in {ttfa:.0f}ms (reused={reused}, conn={conn_ms:.0f}ms)"
                            )
                        if raw_bytes:
                            output_emitter.push(raw_bytes)
                    elif ptype == "event" and payload.get("data", {}).get("event_type") == "final":
                        completed_cleanly = True
                        break
                    elif ptype == "error":
                        raise APIStatusError(
                            message=str(payload.get("data", {}).get("message", payload)),
                            status_code=400,
                            request_id=request_id,
                            body=None,
                        )
                elif msg.type in (aiohttp.WSMsgType.CLOSE, aiohttp.WSMsgType.CLOSED, aiohttp.WSMsgType.ERROR):
                    break

        send_task = asyncio.create_task(_send_loop())
        recv_task = asyncio.create_task(_recv_loop())
        try:
            await send_task
            if sent_any_text:
                await recv_task
                output_emitter.flush()
            else:
                completed_cleanly = True
                recv_task.cancel()
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            raise APIConnectionError(f"BulbulV4FlashTTS WS stream failed: {exc}") from exc
        finally:
            await utils.aio.gracefully_cancel(send_task, recv_task)
            output_emitter.end_segment()
            output_emitter.end_input()
            if completed_cleanly:
                await self._v4._release_clean_ws(ws)
            else:
                # Strict barge-in / abort: close old socket immediately & warm replacement
                await self._v4._close_immediately(ws)
