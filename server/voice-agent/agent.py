import asyncio
import hashlib
import hmac
import json
import logging
import os
import re
import time
from dataclasses import dataclass, field
from typing import Annotated, Any, Dict, List, Optional, AsyncIterable, AsyncGenerator, Tuple
from dotenv import load_dotenv
from pydantic import Field
from livekit import rtc
from livekit.agents import (
    Agent,
    AgentServer,
    AgentSession,
    JobContext,
    JobProcess,
    RunContext,
    TurnHandlingOptions,
    cli,
    get_job_context,
    metrics,
    room_io,
)
from livekit.agents import llm
from livekit.agents.llm import ChatMessage, ToolError, function_tool
from livekit.agents.voice import UserStateChangedEvent, ModelSettings
from livekit.agents.voice.events import (
    AgentStateChangedEvent,
    ConversationItemAddedEvent,
    MetricsCollectedEvent,
    UserInputTranscribedEvent,
)

# Top-level plugin imports on main thread
import aiohttp
from livekit.plugins import sarvam, silero
from sarvam_v4_tts import (
    BulbulV4FlashTTS,
    OFFICIAL_SARVAM_TTS_WS_URL,
    normalize_sarvam_tts_lang,
    resolve_bulbul_v4_speaker,
)

# Per-event-loop HTTP client sessions (AgentServer runs jobs across threads/loops)
_loop_http_sessions: Dict[int, aiohttp.ClientSession] = {}


def _get_http_session() -> aiohttp.ClientSession:
    loop = asyncio.get_running_loop()
    lid = id(loop)
    sess = _loop_http_sessions.get(lid)
    if sess is None or sess.closed:
        connector = aiohttp.TCPConnector(limit=32, keepalive_timeout=60)
        sess = aiohttp.ClientSession(connector=connector)
        _loop_http_sessions[lid] = sess
    return sess


async def _close_loop_http_session() -> None:
    try:
        lid = id(asyncio.get_running_loop())
    except RuntimeError:
        return
    sess = _loop_http_sessions.pop(lid, None)
    if sess is not None and not sess.closed:
        await sess.close()

try:
    from livekit.plugins import noise_cancellation
except ImportError:
    noise_cancellation = None

from coach.opener_budget import PROMPT_VERSION, OpenerBudget, filter_streaming_opener
from coach.confirmation_classifier import verify_voice_confirmation, classify_confirmation
from onboarding_spec import (
    MANDATORY_IDS,
    QuestionSpec,
    SPEC_BY_ID,
    build_trimmed_onboarding_prompt,
    detect_pending_readback_candidate,
    extract_partial_fields,
    is_affirmative_confirmation,
    is_noise_or_unknown,
    is_partial_fragment_for_question,
    pick_next_questions,
    validate_and_normalize_answer,
)
from onboarding_save_queue import OnboardingSaveQueue
from context_pack import (
    CoachState,
    ContextPack,
    ProfileEssential,
    DayMetrics,
    SevenDaySummary,
    ActivePlan,
    OpenIssue,
    LastCall,
    NextCall,
)

logger = logging.getLogger("HealthFreakVoiceAgent")

COACH_NAME = "Coach Mack"
COACH_SPOKEN_GREETING_HI = "मैं Coach Mack हूँ"

load_dotenv()
parent_env = os.path.join(os.path.dirname(__file__), "..", ".env")
if os.path.exists(parent_env):
    load_dotenv(parent_env)

SARVAM_FEMALE_SPEAKERS = {
    "ritu", "pooja", "simran", "kavya", "ishita", "shreya", "priya",
    "neha", "roopa", "amelia", "sophia", "suhani", "rupali", "tanya", "shruti", "kavitha"
}

FITNESS_KEYTERMS = [
    "paneer", "dalia", "chhole", "poha", "roti", "dal", "khichdi", "idli",
    "dosa", "upma", "curd", "sattu", "rajma", "paratha", "sabzi", "cardio",
    "squat", "deadlift", "pushup", "pullup", "pranayam", "surya namaskar",
    "whey protein", "creatine", "multivitamin", "ashwagandha", "omega-3",
    "kilo", "gram", "calorie"
]

def _get_speaker_gender() -> str:
    tts_choice = os.getenv("TTS_CHOICE", "sarvam").lower()
    if tts_choice == "sarvam":
        speaker = os.getenv("SARVAM_SPEAKER", "shubh").lower()
        if speaker in SARVAM_FEMALE_SPEAKERS:
            return "female"
    return "male"

def _has_active_red_flag(text_lower: str) -> bool:
    """Return True only for unnegated medical emergency symptoms (e.g. skip 'no chest pain or dizziness')."""
    if not text_lower:
        return False
    neg_prefix = r"(?:no|not|never|don't|dont|do not|without|neither|nahi|nahin|nai|koi)\s+(?:\w+\s+){0,3}"
    neg_suffix = r"\s+(?:nahi|nahin|nai)\b"
    patterns = (
        r"\b(?:chest\s*pain|chhati\s*(?:mein\s*)?dard|chhaati\s*(?:mein\s*)?dard)\b",
        r"\b(?:shortness\s+of\s+breath|can'?t\s+breathe|saans\s+nahi)\b",
        r"\b(?:fainting|fainted|passed\s+out|behoshi|behosh)\b",
        r"\b(?:palpitations?|racing\s+heart)\b",
    )
    for pat in patterns:
        for m in re.finditer(pat, text_lower, re.IGNORECASE):
            prefix_win = text_lower[max(0, m.start() - 40):m.start()]
            suffix_win = text_lower[m.end():min(len(text_lower), m.end() + 24)]
            if re.search(neg_prefix + r"$", prefix_win, re.IGNORECASE):
                continue
            if re.search(r"^" + neg_suffix, suffix_win, re.IGNORECASE):
                continue
            return True
    return False


def _build_instructions(context_pack: Optional[ContextPack] = None, is_anonymous: bool = False) -> str:
    gender = _get_speaker_gender()
    gender_rule = (
        "Hindi grammar: feminine verbs (सकती, करूँगी)."
        if gender == "female"
        else "Hindi grammar: masculine verbs (सकता, करूँगा)."
    )

    base = (
        f"You are {COACH_NAME}, HealthFreak AI wellness coach. Warm, direct, practical, {gender_rule}\n"
        "Speech rules: Answer first directly. NEVER repeat 'मैं Coach Mack हूँ', 'Main Coach Mack hoon', or 'I am Coach Mack' in replies unless the user asks who you are. "
        "Keep replies to 1-3 short spoken sentences (max 4; 5 for weekly summary). No markdown, bullets, emoji, or lists.\n"
        "Language: match user script/language (Hindi/Devanagari, Roman Hinglish, English); use 'आप'. Respect user's diet (e.g. vegetarian).\n"
        "Coaching rules: Give 1 specific concrete action; at most 1 follow-up question when needed. "
        "Follow up on Open Issues only (never mention Resolved issues). Never invent memory or restart onboarding.\n"
        "Workouts: NEVER invent exercise plans verbally; call `suggest_workout` whenever user asks for a workout right now, or confirm briefly that you will send their workout/diet plan in Coach Chat right after the call.\n"
        "Meals & Diet Plans: If the user asks for a diet chart, meal suggestions, or workout plan to be sent after/during the call ('chat me bhej dena', 'send me a diet plan'), warmly confirm in 1 short sentence that you will prepare and send their personalized plan in chat right after the call ends, factoring in their situation and recent intake — NEVER recite long food lists or repetitive dal-chawal plans aloud, and NEVER call `log_meal` for suggested or future meals.\n"
        "Tools: `log_meal` (ONLY when the user explicitly says they ALREADY ATE/DRANK food; NEVER log un-eaten or recommended meals; if it returns NEEDS_CLARIFICATION ask that exact short question), "
        "`log_sleep` (ONLY when user asks to log/update sleep — NEVER call log_workout for sleep), `log_water` (asks size if ambiguous like '2 bottles'), `log_workout` (exercise only), `log_weight` (logs body weight in kg), `log_caffeine` (logs coffee/tea/caffeine drink), "
        "`suggest_workout` (immediate workout routines & body-part plans), `create_plan_draft` (full multi-week routine draft), "
        "`query_progress_analytics` (ON-DEMAND scoped summary for day/week/30-day/weight_week — analyze what the user failed & could have done better, never just read numbers), "
        "`update_routine_plan` (change tomorrow/today workouts, boost strength, change breakfast/daily meals, non-veg requests, weekly plan, log km -> steps, backfill 7d coffee, swap microbiome foods like walnuts, log period start, update skin type, or remove mistakenly logged meal; past planned dates cannot be edited), "
        "`resolve_issue`, `record_issue`, `end_call` (when user wants to hang up or says goodbye).\n"
        "Safety: For red-flag symptoms (chest pain, breathing trouble, fainting) tell them to call 112 right now. Never alter medications or diagnose."
    )

    if not is_anonymous and context_pack:
        rendered_pack = context_pack.render_prompt_text()
        return f"{base}\n\n{rendered_pack}"
    elif is_anonymous:
        return f"{base}\n\n[ANONYMOUS CALL MODE: No persistent health memory or database writes.]"
    return base

def _require_sarvam_api_key() -> str:
    key = (os.getenv("SARVAM_API_KEY") or "").strip()
    if not key:
        raise RuntimeError(
            "SARVAM_API_KEY is required for HealthFreak Voice Agent. "
            "Set SARVAM_API_KEY in the environment (GPT and LiveKit Inference fallbacks are disabled)."
        )
    return key


def _build_stt():
    _require_sarvam_api_key()
    stt_choice = os.getenv("STT_CHOICE", "sarvam_realtime").lower()
    if stt_choice == "sarvam_legacy":
        return sarvam.STT(
            model=os.getenv("SARVAM_STT_MODEL", "saaras:v4"),
            language=os.getenv("SARVAM_STT_LANGUAGE", "hi-IN"),
            mode=os.getenv("SARVAM_STT_MODE", "codemix"),
        )
    if stt_choice not in ("sarvam", "sarvam_realtime"):
        raise RuntimeError(
            f"Unsupported STT_CHOICE={stt_choice!r}: LiveKit Inference STT is disabled; use 'sarvam' or 'sarvam_legacy'."
        )
    # Primary: true streaming realtime STT via Saaras v4 (saaras:v4)
    return sarvam.STTRealtime(
        language=os.getenv("SARVAM_STT_LANGUAGE", "hi-IN"),
        model=os.getenv("SARVAM_STT_MODEL", "saaras:v4"),
        stream_type=os.getenv("SARVAM_STT_STREAM_TYPE", "fast"),
        mode=os.getenv("SARVAM_STT_MODE", "codemix"),
        endpointing=os.getenv("SARVAM_STT_ENDPOINTING", "vad"),
        sample_rate=16000,
        keyterms=FITNESS_KEYTERMS,
        vad_min_speech_ms=int(os.getenv("SARVAM_VAD_MIN_SPEECH_MS", "120")),
        vad_min_silence_ms=int(os.getenv("SARVAM_VAD_MIN_SILENCE_MS", "450")),
    )

def _build_tts(target_language_code: Optional[str] = None):
    _require_sarvam_api_key()
    tts_choice = os.getenv("TTS_CHOICE", "sarvam").lower()
    tts_model = os.getenv("SARVAM_TTS_MODEL", "bulbul:v4-flash").lower()
    resolved_lang = normalize_sarvam_tts_lang(
        target_language_code
        or os.getenv("SARVAM_TTS_LANG")
        or os.getenv("SARVAM_DEFAULT_COACH_LANG")
        or "en-IN"
    )
    if tts_choice != "sarvam":
        raise RuntimeError(
            f"Unsupported TTS_CHOICE={tts_choice!r}: LiveKit Inference TTS is disabled; use 'sarvam'."
        )
    if tts_model == "bulbul:v4-flash":
        # Custom adapter targeting official /text-to-speech/ws?model=bulbul:v4-flash (linear16, prewarmed)
        v4_speaker = resolve_bulbul_v4_speaker(os.getenv("SARVAM_V4_SPEAKER", "shubh_enhi_companion"))
        return BulbulV4FlashTTS(
            target_language_code=resolved_lang,
            speaker=v4_speaker,
            speech_sample_rate=int(os.getenv("SARVAM_TTS_SAMPLE_RATE", "24000")),
            pace=float(os.getenv("SARVAM_TTS_PACE", "1.0")),
            temperature=float(os.getenv("SARVAM_TTS_TEMPERATURE", "0.6")),
            output_audio_codec=os.getenv("SARVAM_TTS_CODEC", "linear16"),
            min_buffer_size=max(30, int(os.getenv("SARVAM_TTS_MIN_BUFFER_SIZE", "30"))),
            ws_url=OFFICIAL_SARVAM_TTS_WS_URL,
            http_session=_get_http_session(),
        )
    # Legacy target: bulbul:v3 + 'shubh' over persistent WebSocket
    return sarvam.TTS(
        model="bulbul:v3",
        target_language_code=resolved_lang,
        speaker=os.getenv("SARVAM_SPEAKER", "shubh"),
        pace=float(os.getenv("SARVAM_TTS_PACE", "1.0")),
        temperature=float(os.getenv("SARVAM_TTS_TEMPERATURE", "0.6")),
        min_buffer_size=max(30, int(os.getenv("SARVAM_TTS_MIN_BUFFER_SIZE", "30"))),
        http_session=_get_http_session(),
    )

def _build_llm():
    """
    Primary LLM: sarvam-105b-conversations (India region, low TTFT).
    Requires SARVAM_API_KEY; GPT and LiveKit Inference fallbacks are disabled.
    """
    _require_sarvam_api_key()
    provider = os.getenv("LLM_PROVIDER", "sarvam").lower()
    if provider != "sarvam":
        raise RuntimeError(
            f"Unsupported LLM_PROVIDER={provider!r}: GPT and LiveKit Inference fallbacks are disabled; use 'sarvam'."
        )

    sarvam_model = os.getenv("SARVAM_LLM_MODEL", "sarvam-105b-conversations")
    return sarvam.LLM(
        model=sarvam_model,
        temperature=float(os.getenv("SARVAM_LLM_TEMPERATURE", "0.35")),
        max_tokens=int(os.getenv("SARVAM_LLM_MAX_TOKENS", "200")),
    )

async def _publish_ui_event(coach_state: CoachState, event_type: str, payload: Dict[str, Any]) -> None:
    room = getattr(coach_state, "room", None)
    if room is None:
        return
    try:
        envelope = json.dumps({"type": event_type, **payload}, ensure_ascii=False).encode("utf-8")
        await room.local_participant.publish_data(
            envelope,
            reliable=True,
            topic="healthfreak_events",
        )
    except Exception as err:
        logger.warning(f"Non-fatal DataChannel publish failure ({event_type}): {err}")


MAX_SINGLE_CALL_SECONDS = 480


def compute_call_timer_plan(
    remaining_seconds: Optional[Any],
    max_call_seconds: Optional[Any] = None,
) -> tuple[int, Optional[int]]:
    """
    Returns (effective_limit_seconds, warning_at_seconds_from_start).
    Always caps single calls at 480s (8 min). Emits 1-minute warning when limit > 65s.
    """
    max_cap = MAX_SINGLE_CALL_SECONDS
    if max_call_seconds is not None:
        try:
            max_cap = min(MAX_SINGLE_CALL_SECONDS, max(0, int(float(max_call_seconds))))
        except (TypeError, ValueError):
            max_cap = MAX_SINGLE_CALL_SECONDS

    rem = max_cap
    if remaining_seconds is not None:
        try:
            rem = max(0, int(float(remaining_seconds)))
        except (TypeError, ValueError):
            rem = max_cap

    effective_limit = min(max_cap, rem)
    if effective_limit <= 0:
        return (0, None)
    warning_at = effective_limit - 60 if effective_limit > 65 else None
    return (effective_limit, warning_at)


async def _shutdown_session_and_room(
    session: Optional[AgentSession],
    coach_state: CoachState,
    room: Any = None,
    job_ctx: Any = None,
    reason: str = "agent_ended",
) -> None:
    await _publish_ui_event(
        coach_state,
        "call_ended",
        {"reason": reason, "call_mode": getattr(coach_state, "call_mode", "normal")},
    )
    if room is not None:
        await asyncio.sleep(0.25)
    if session is not None:
        try:
            session.shutdown()
        except Exception:
            pass
    if job_ctx is not None:
        try:
            await job_ctx.delete_room()
        except Exception:
            pass
        try:
            job_ctx.shutdown()
        except Exception:
            pass


async def _run_call_duration_enforcer(
    session: AgentSession,
    coach_state: CoachState,
    effective_limit: int,
    warning_at: Optional[int],
    room: Any = None,
    job_ctx: Any = None,
) -> None:
    """Enforces remaining plan minutes + 8-min max cutoff, warning 1 min before the end."""
    try:
        elapsed_wait = 0
        if warning_at is not None and warning_at > 0:
            await asyncio.sleep(warning_at)
            elapsed_wait = warning_at
            await _publish_ui_event(coach_state, "time_warning", {"seconds_remaining": 60})
            warn_msg = (
                "Ek minute bacha hai is call mein. Jo aakhiri zaroori baat hai wo bata dijiye, phir hum wrap up karenge."
                if str(coach_state.language or "").startswith("hi")
                else "Just a heads-up, we have about 1 minute remaining on this call, so let's begin wrapping up cleanly."
            )
            try:
                if hasattr(session, "generate_reply"):
                    session.generate_reply(
                        instructions=f"[SYSTEM TIME WARNING]: {warn_msg} Keep it brief and natural in one short sentence."
                    )
                elif hasattr(session, "say"):
                    session.say(warn_msg)
            except Exception as warn_err:
                logger.warning(f"Failed to deliver 1-minute warning: {warn_err}")

        remaining_after_warn = max(0, effective_limit - elapsed_wait)
        if remaining_after_warn > 0:
            await asyncio.sleep(remaining_after_warn)

        coach_state.stop_reason = "time_limit"
        is_onb = getattr(coach_state, "call_mode", "normal") in ("onboarding_new", "onboarding_resume")
        goodbye_msg = (
            "Hamara 5 minute ka free onboarding call time poora ho gaya hai. Aap baaki ke sawaal Coach Chat mein text karke poore kar sakte hain. Bye, take care!"
            if is_onb and str(coach_state.language or "").startswith("hi")
            else (
                "Your 5-minute free onboarding call time is up, and you can finish any remaining questions right in Coach Chat! Goodbye and take care!"
                if is_onb
                else (
                    "Hamara call time poora ho gaya hai. Apna khayal rakhiyega, phir baat hogi! Goodbye!"
                    if str(coach_state.language or "").startswith("hi")
                    else "Our call time for now has ended. Take great care of yourself, and goodbye!"
                )
            )
        )
        try:
            if hasattr(session, "say"):
                handle = session.say(goodbye_msg)
                if handle is not None and hasattr(handle, "__await__"):
                    await asyncio.wait_for(handle, timeout=6.0)
                else:
                    await asyncio.sleep(3.0)
            elif hasattr(session, "generate_reply"):
                session.generate_reply(
                    instructions=f"[SYSTEM TIME CUTOFF]: Say this exact goodbye and stop: {goodbye_msg}"
                )
                await asyncio.sleep(4.0)
        except Exception as bye_err:
            logger.warning(f"Failed waiting on goodbye speech: {bye_err}")

        await _shutdown_session_and_room(
            session,
            coach_state,
            room=room,
            job_ctx=job_ctx,
            reason="time_limit",
        )
    except asyncio.CancelledError:
        return


async def _shutdown_agent_room(context: RunContext, coach_state: CoachState, reason: str = "agent_ended") -> None:
    """Publishes call_ended over DataChannel before shutting down session & deleting room so mobile UI closes cleanly."""
    has_room = getattr(coach_state, "room", None) is not None
    await _publish_ui_event(coach_state, "call_ended", {"reason": reason})
    if has_room:
        await asyncio.sleep(0.25)
    sess = getattr(context, "session", None)
    if sess is None:
        return
    try:
        job_ctx = get_job_context()
        if hasattr(sess, "once"):
            async def _on_close(_ev=None):
                try:
                    await job_ctx.delete_room()
                except Exception:
                    pass
                try:
                    job_ctx.shutdown()
                except Exception:
                    pass
            sess.once("close", lambda ev: asyncio.create_task(_on_close(ev)))
    except Exception:
        pass
    try:
        sess.shutdown()
    except Exception:
        pass

_pending_turn_tasks: Dict[str, List[asyncio.Task]] = {}


def _track_turn_task(call_id: Optional[str], task: asyncio.Task) -> None:
    if not call_id:
        return
    bucket = _pending_turn_tasks.setdefault(call_id, [])
    bucket.append(task)

    def _cleanup(_t: asyncio.Task) -> None:
        try:
            bucket.remove(_t)
        except ValueError:
            pass

    task.add_done_callback(_cleanup)


async def _flush_pending_turn_tasks(call_id: str, timeout_s: float = 2.5) -> None:
    tasks = list(_pending_turn_tasks.get(call_id) or [])
    if not tasks:
        return
    try:
        await asyncio.wait_for(asyncio.gather(*tasks, return_exceptions=True), timeout=timeout_s)
    except Exception:
        pass
    _pending_turn_tasks.pop(call_id, None)


def _setup_eval_logging(session: AgentSession, stt_language: str, call_id: str | None = None, coach_state: Optional[CoachState] = None) -> None:
    last_user_turn: Dict[str, Any] = {
        "transcript": "",
        "language": stt_language,
        "speech_end_ts": 0.0,
        "stt_final_ts": 0.0,
        "llm_ttft_ms": None,
        "tts_ttfb_ms": None,
        "tts_acquire_ms": None,
        "tts_duration_ms": None,
        "eou_delay_ms": None,
        "stt_delay_ms": None,
        "playback_start_ts": 0.0,
    }
    turn_counter = {"index": 0}

    def _write_latency_jsonl(record: Dict[str, Any]) -> None:
        log_path = os.getenv("LATENCY_LOG_PATH", "")
        if not log_path:
            return
        try:
            with open(log_path, "a", encoding="utf-8") as f:
                f.write(json.dumps(record, ensure_ascii=False) + "\n")
                f.flush()
        except Exception as err:
            logger.warning(f"Failed to append to LATENCY_LOG_PATH: {err}")

    async def _send_transcript_turn(turn_idx: int, role: str, text: str) -> None:
        if not call_id:
            return
        try:
            backend_url = _get_backend_url()
            path = "/api/coach/transcript-turn"
            payload = json.dumps({"turn_index": turn_idx, "role": role, "text": text}).encode("utf-8")
            headers = sign_coach_request("POST", path, call_id, payload)
            headers["Content-Type"] = "application/json"
            http_sess = _get_http_session()
            async with http_sess.post(f"{backend_url}{path}", data=payload, headers=headers, timeout=aiohttp.ClientTimeout(total=4)) as resp:
                if resp.status != 200:
                    logger.warning(f"Failed to persist turn {turn_idx}: HTTP {resp.status}")
        except Exception as err:
            logger.warning(f"Non-fatal error persisting transcript turn {turn_idx}: {err}")

    @session.on("user_state_changed")
    def _on_user_state(ev: UserStateChangedEvent) -> None:
        if getattr(ev, "old_state", None) == "speaking" and getattr(ev, "new_state", None) != "speaking":
            last_user_turn["speech_end_ts"] = time.perf_counter()
            last_user_turn["llm_ttft_ms"] = None
            last_user_turn["tts_ttfb_ms"] = None
            last_user_turn["tts_acquire_ms"] = None
            last_user_turn["tts_duration_ms"] = None
            last_user_turn["eou_delay_ms"] = None
            last_user_turn["stt_delay_ms"] = None
            last_user_turn["playback_start_ts"] = 0.0
            if coach_state:
                coach_state.last_tool_ms = 0.0

    @session.on("metrics_collected")
    def _on_metrics(ev: MetricsCollectedEvent) -> None:
        m = getattr(ev, "metrics", None)
        if m is None:
            return
        if isinstance(m, metrics.LLMMetrics):
            if isinstance(m.ttft, (int, float)) and m.ttft > 0:
                last_user_turn["llm_ttft_ms"] = round(m.ttft * 1000.0, 1)
        elif isinstance(m, metrics.TTSMetrics):
            if isinstance(m.ttfb, (int, float)) and m.ttfb > 0:
                last_user_turn["tts_ttfb_ms"] = round(m.ttfb * 1000.0, 1)
            if isinstance(m.acquire_time, (int, float)) and m.acquire_time > 0:
                last_user_turn["tts_acquire_ms"] = round(m.acquire_time * 1000.0, 1)
            if isinstance(m.duration, (int, float)) and m.duration > 0:
                last_user_turn["tts_duration_ms"] = round(m.duration * 1000.0, 1)
            logger.info(
                f"[Latency/TTS] tts_ttfb={last_user_turn['tts_ttfb_ms']}ms "
                f"tts_acquire={last_user_turn['tts_acquire_ms']}ms "
                f"tts_gen={last_user_turn['tts_duration_ms']}ms"
            )
        elif isinstance(m, metrics.EOUMetrics):
            if isinstance(m.end_of_utterance_delay, (int, float)) and m.end_of_utterance_delay >= 0:
                last_user_turn["eou_delay_ms"] = round(m.end_of_utterance_delay * 1000.0, 1)
            if isinstance(m.transcription_delay, (int, float)) and m.transcription_delay >= 0:
                last_user_turn["stt_delay_ms"] = round(m.transcription_delay * 1000.0, 1)
        else:
            ttft = getattr(m, "ttft", None)
            if isinstance(ttft, (int, float)) and ttft > 0:
                last_user_turn["llm_ttft_ms"] = round(ttft * 1000.0, 1)
            ttfb = getattr(m, "ttfb", None)
            if isinstance(ttfb, (int, float)) and ttfb > 0:
                last_user_turn["tts_ttfb_ms"] = round(ttfb * 1000.0, 1)

    @session.on("function_tools_executed")
    def _on_tools_executed(ev: Any) -> None:
        calls = getattr(ev, "function_calls", None) or []
        outs = getattr(ev, "function_call_outputs", None) or []
        if calls and outs and coach_state:
            total_tool_ms = 0.0
            for c, o in zip(calls, outs):
                c_ts = getattr(c, "created_at", None)
                o_ts = getattr(o, "created_at", None)
                if isinstance(c_ts, (int, float)) and isinstance(o_ts, (int, float)) and o_ts >= c_ts:
                    total_tool_ms += (o_ts - c_ts) * 1000.0
            if total_tool_ms > 0 and not coach_state.last_tool_ms:
                coach_state.last_tool_ms = round(total_tool_ms, 1)

    @session.on("agent_state_changed")
    def _on_agent_state(ev: AgentStateChangedEvent) -> None:
        if getattr(ev, "new_state", None) == "speaking" and last_user_turn["playback_start_ts"] == 0.0:
            last_user_turn["playback_start_ts"] = time.perf_counter()
            early = getattr(session, "_early_assistant_metrics", None) or {}
            if last_user_turn.get("llm_ttft_ms") is None and isinstance(early.get("llm_node_ttft"), (int, float)):
                last_user_turn["llm_ttft_ms"] = round(early["llm_node_ttft"] * 1000.0, 1)
            if last_user_turn.get("tts_ttfb_ms") is None and isinstance(early.get("tts_node_ttfb"), (int, float)):
                last_user_turn["tts_ttfb_ms"] = round(early["tts_node_ttfb"] * 1000.0, 1)
            anchor = last_user_turn["speech_end_ts"] or last_user_turn["stt_final_ts"]
            e2e_s = early.get("e2e_latency")
            total_ms = (
                round(e2e_s * 1000.0, 1)
                if isinstance(e2e_s, (int, float)) and e2e_s > 0
                else (round((last_user_turn["playback_start_ts"] - anchor) * 1000.0, 1) if anchor > 0 else None)
            )
            if total_ms is not None:
                tool_ms = round(coach_state.last_tool_ms, 1) if coach_state and getattr(coach_state, "last_tool_ms", 0.0) else 0.0
                logger.info(
                    f"[Latency] TTFA={total_ms}ms stt_delay={last_user_turn.get('stt_delay_ms')}ms "
                    f"eou_delay={last_user_turn.get('eou_delay_ms')}ms llm_ttft={last_user_turn.get('llm_ttft_ms')}ms "
                    f"tool_ms={tool_ms}ms tts_ttfb={last_user_turn.get('tts_ttfb_ms')}ms"
                )

    @session.on("user_input_transcribed")
    def _on_transcript(ev: UserInputTranscribedEvent) -> None:
        if ev.is_final and ev.transcript.strip():
            transcript_text = ev.transcript.strip()
            now_perf = time.perf_counter()
            if last_user_turn["speech_end_ts"] == 0.0:
                last_user_turn["speech_end_ts"] = now_perf
            last_user_turn["transcript"] = transcript_text
            last_user_turn["language"] = str(ev.language) if ev.language else stt_language
            last_user_turn["stt_final_ts"] = now_perf
            record = {
                "event": "user_speech",
                "timestamp": time.time(),
                "user_transcript": transcript_text,
                "stt_language": last_user_turn["language"],
            }
            if os.getenv("DEV_TRANSCRIPT_LOG") == "1":
                try:
                    with open("transcripts.jsonl", "a", encoding="utf-8") as f:
                        f.write(json.dumps(record, ensure_ascii=False) + "\n")
                        f.flush()
                except Exception as err:
                    logger.warning(f"Failed to append to transcripts.jsonl: {err}")

            turn_idx = turn_counter["index"]
            turn_counter["index"] += 1
            try:
                t = asyncio.create_task(_send_transcript_turn(turn_idx, "user", transcript_text))
                _track_turn_task(call_id, t)
            except Exception as err:
                logger.warning(f"Failed to schedule user turn persistence: {err}")

    @session.on("conversation_item_added")
    def _on_item_added(ev: ConversationItemAddedEvent) -> None:
        item = getattr(ev, "item", None)
        if isinstance(item, ChatMessage) and item.role == "user":
            u_metrics = getattr(item, "metrics", None) or {}
            if isinstance(u_metrics.get("transcription_delay"), (int, float)):
                last_user_turn["stt_delay_ms"] = round(u_metrics["transcription_delay"] * 1000.0, 1)
            if isinstance(u_metrics.get("end_of_turn_delay"), (int, float)):
                last_user_turn["eou_delay_ms"] = round(u_metrics["end_of_turn_delay"] * 1000.0, 1)
            return
        if isinstance(item, ChatMessage) and item.role == "assistant":
            reply_text = (item.text_content or "").strip()
            a_metrics = getattr(item, "metrics", None) or {}
            if isinstance(a_metrics.get("llm_node_ttft"), (int, float)) and a_metrics["llm_node_ttft"] > 0:
                last_user_turn["llm_ttft_ms"] = round(a_metrics["llm_node_ttft"] * 1000.0, 1)
            if isinstance(a_metrics.get("tts_node_ttfb"), (int, float)) and a_metrics["tts_node_ttfb"] > 0:
                last_user_turn["tts_ttfb_ms"] = round(a_metrics["tts_node_ttfb"] * 1000.0, 1)
            now_perf = time.perf_counter()
            anchor = last_user_turn["speech_end_ts"] or last_user_turn["stt_final_ts"]
            e2e_s = a_metrics.get("e2e_latency")
            ttfa_ms = (
                round(e2e_s * 1000.0, 1)
                if isinstance(e2e_s, (int, float)) and e2e_s > 0
                else (
                    round((last_user_turn["playback_start_ts"] - anchor) * 1000.0, 1)
                    if anchor > 0 and last_user_turn["playback_start_ts"] > 0
                    else None
                )
            )
            total_latency = round(now_perf - anchor, 3) if anchor > 0 else 0.0
            ttfa_sec = round(ttfa_ms / 1000.0, 3) if ttfa_ms is not None else None
            tool_ms = round(coach_state.last_tool_ms, 1) if coach_state and getattr(coach_state, "last_tool_ms", 0.0) else 0.0
            record = {
                "event": "coach_reply",
                "call_id": call_id,
                "call_mode": getattr(coach_state, "call_mode", "normal") if coach_state else "normal",
                "timestamp": time.time(),
                "user_transcript": last_user_turn["transcript"],
                "coach_reply": reply_text,
                "stt_language": last_user_turn["language"],
                "turn_latency_sec": total_latency,
                "ttfa_sec": ttfa_sec,
                "total_ms": ttfa_ms,
                "stt_delay_ms": last_user_turn.get("stt_delay_ms") or (round((last_user_turn["stt_final_ts"] - anchor) * 1000.0, 1) if anchor > 0 and last_user_turn["stt_final_ts"] >= anchor else None),
                "eou_delay_ms": last_user_turn.get("eou_delay_ms"),
                "safety_validated_ms": round((coach_state.last_safety_validated_ts - anchor) * 1000.0, 1) if coach_state and anchor > 0 and coach_state.last_safety_validated_ts >= anchor else None,
                "llm_ttft_ms": last_user_turn.get("llm_ttft_ms"),
                "tool_ms": tool_ms,
                "tts_ttfb_ms": last_user_turn.get("tts_ttfb_ms"),
            }
            logger.info(
                f"[Latency/Turn] mode={record['call_mode']} stt={record['stt_delay_ms']}ms "
                f"eou={record['eou_delay_ms']}ms llm_ttft={record['llm_ttft_ms']}ms "
                f"tool={tool_ms}ms tts_ttfb={record['tts_ttfb_ms']}ms total={ttfa_ms}ms"
            )
            _write_latency_jsonl(record)
            if os.getenv("DEV_TRANSCRIPT_LOG") == "1":
                try:
                    with open("transcripts.jsonl", "a", encoding="utf-8") as f:
                        f.write(json.dumps(record, ensure_ascii=False) + "\n")
                        f.flush()
                except Exception as err:
                    logger.warning(f"Failed to append to transcripts.jsonl: {err}")
            last_user_turn["speech_end_ts"] = 0.0
            last_user_turn["stt_final_ts"] = 0.0
            last_user_turn["playback_start_ts"] = 0.0

            if coach_state and getattr(coach_state, "onboarding_runtime", None) is not None:
                rt = coach_state.onboarding_runtime
                rt.note_assistant_turn_finished(coach_state.latest_user_transcript, reply_text)
                agent_ref = getattr(session, "current_agent", None)
                if agent_ref is not None and hasattr(agent_ref, "update_instructions"):
                    try:
                        asyncio.create_task(agent_ref.update_instructions(rt.render_trimmed_prompt()))
                    except Exception:
                        pass

            if reply_text:
                turn_idx = turn_counter["index"]
                turn_counter["index"] += 1
                try:
                    t = asyncio.create_task(_send_transcript_turn(turn_idx, "agent", reply_text))
                    _track_turn_task(call_id, t)
                except Exception as err:
                    logger.warning(f"Failed to schedule agent turn persistence: {err}")

async def _notify_call_ended(call_id: str, reason: str = "completed", duration_s: Optional[int] = None) -> None:
    if not call_id:
        return
    try:
        backend_url = _get_backend_url()
        path = "/api/coach/call-ended"
        body_dict: Dict[str, Any] = {"reason": reason}
        if duration_s is not None:
            body_dict["duration_s"] = max(0, int(duration_s))
        payload = json.dumps(body_dict).encode("utf-8")
        headers = sign_coach_request("POST", path, call_id, payload)
        headers["Content-Type"] = "application/json"
        http_sess = _get_http_session()
        async with http_sess.post(f"{backend_url}{path}", data=payload, headers=headers, timeout=aiohttp.ClientTimeout(total=8)) as resp:
            if resp.status == 200:
                logger.info(f"Post-call extraction completed for {call_id}")
            else:
                logger.warning(f"Call-ended notification returned HTTP {resp.status}")
    except Exception as err:
        logger.warning(f"Non-fatal error notifying call-ended for {call_id}: {err}")

def sign_coach_request(method: str, path_with_query: str, call_id: str, body: bytes = b"") -> dict[str, str]:
    secret = os.getenv("COACH_HMAC_SECRET", "")
    if not secret:
        if os.getenv("NODE_ENV") == "production":
            raise RuntimeError("COACH_HMAC_SECRET is required in production environment.")
        secret = "dev_ephemeral_coach_secret_fallback_key"
    timestamp = str(int(time.time() * 1000))
    body_sha256 = hashlib.sha256(body).hexdigest()
    canonical = f"{timestamp}\n{method.upper()}\n{path_with_query}\n{body_sha256}\n{call_id}"
    signature = hmac.new(secret.encode("utf-8"), canonical.encode("utf-8"), hashlib.sha256).hexdigest()
    return {
        "X-Coach-Call-Id": call_id,
        "X-Coach-Timestamp": timestamp,
        "X-Coach-Signature": signature,
    }

def _detect_explicit_language_request(text: str) -> Optional[str]:
    """Return canonical TTS language code ('en-IN' or 'hi-IN') when user asks to switch language."""
    s = (text or "").strip().lower()
    if not s:
        return None
    if re.search(
        r"(?:\b(?:talk|speak|switch|reply|continue|ask|chat|conversation|baat)\b.{0,28}\benglish\b"
        r"|\bin english\b|\benglish (?:only|please|mein|me|me baat|mein baat)\b|अंग्रेजी)",
        s,
    ) and not re.search(r"\b(?:don'?t|do not|not|mat)\s+(?:talk|speak|use)\s+(?:in\s+)?english\b", s):
        return "en-IN"
    if re.search(
        r"(?:\b(?:talk|speak|switch|reply|continue|ask|chat|conversation|baat)\b.{0,28}\b(?:hindi|hinglish)\b"
        r"|\bin (?:hindi|hinglish)\b|\b(?:hindi|hinglish) (?:only|please|mein|me)\b|हिंदी)",
        s,
    ) and not re.search(r"\b(?:don'?t|do not|not|mat)\s+(?:talk|speak|use)\s+(?:in\s+)?(?:hindi|hinglish)\b", s):
        return "hi-IN"
    return None


def _is_negative_rejection(text: str) -> bool:
    s = (text or "").strip().lower()
    if not s:
        return False
    return bool(
        re.match(
            r"^(?:no|nope|nah|nahi|nahin|wrong|galat|incorrect|change that|not correct|नहीं|गलत)\W*$",
            s,
        )
        or re.match(r"^(?:no|nahi|nahin)\s*,", s)
    )


def _bot_suggested_done_or_skip(assistant_text: str) -> bool:
    s = (assistant_text or "").strip().lower()
    if not s:
        return False
    return bool(
        re.search(
            r"\b(?:are we done|we will skip|we['’]?ll skip|skip that|anything else|shall we stop|"
            r"all set|call it a day|end (?:this|the) call|wrap(?:ping)? up)\b",
            s,
        )
    )


def _is_explicit_stop_request(text: str, last_assistant_reply: str = "") -> bool:
    s = (text or "").strip().lower()
    if not s:
        return False
    # Never treat passive agreement with a hallucinated "are we done?" as an explicit request to stop.
    if _bot_suggested_done_or_skip(last_assistant_reply) and re.match(
        r"^(?:yeah|yes|yep|yup|ok|okay|sure|fine|haan|han|theek hai|"
        r"(?:yeah|yes),?\s*(?:we are|we're)?\s*done|we are done|done)\W*$",
        s,
    ):
        return False
    return bool(
        re.search(
            r"\b(?:end (?:this|the) call|hang up|cut (?:this|the) call|disconnect|drop (?:this|the) call|"
            r"stop (?:this )?(?:call|session|onboarding)|cancel (?:this )?call|call (?:me )?(?:back )?later|"
            r"resume later|i (?:have|need|want) to (?:go|stop|leave)|gotta go|let'?s stop|stop for now|"
            r"goodbye|bye bye|call band|phone kaat|baad mein? baat)\b",
            s,
        )
    )


def _is_meta_complaint_or_control(text: str, qid: Optional[str] = None) -> bool:
    """Return True for meta-requests, complaints, filler, noise, or bare split fragments."""
    s = (text or "").strip()
    if not s:
        return True
    if _detect_explicit_language_request(s) is not None:
        return True
    if is_noise_or_unknown(s):
        return True
    if re.match(r"^(?:average|ok(?:ay)?|fine|normal|alright)\W*$", s, re.I):
        return True
    if re.search(
        r"\b(?:already\s+(?:answered|told|said)|didn'?t\s+i\s+(?:tell|told|say)|"
        r"asking\s+so\s+many\s+questions|so\s+many\s+questions|same\s+question|"
        r"still\s+(?:speaking\s+)?hindi|why\s+are\s+you\s+asking|you\s+already\s+asked|"
        r"i\s+already\s+told|just\s+told\s+you|stop\s+repeating|are\s+you\s+listening|"
        r"bata\s+chuka|kitne\s+sawaal|kitne\s+question|dobara\s+kyu|phir\s+se|fir\s+se)\b",
        s,
        re.I,
    ):
        return True
    return False


def _looks_like_user_question(text: str) -> bool:
    """Detect clarifying or coaching-related questions back to Coach Mack (distinct from random off-topic chatter)."""
    s = (text or "").strip().lower()
    if not s:
        return False
    return bool(
        re.search(
            r"\b(?:why\s+(?:do\s+you|are\s+you|is\s+this|need|ask)|what\s+do\s+you\s+mean|"
            r"how\s+(?:does|will|many|much)|can\s+you\s+explain|give\s+an?\s+example|"
            r"samajh\s+nahi|kya\s+matlab|kya\s+zarurat|kyu\b|kyon\b|kaise\b|meaning\b|explain\b|example\b)\b",
            s,
        )
    )


@dataclass
class OnboardingRuntime:
    first_name: str = "Friend"
    mode: str = "onboarding_new"
    language: str = "en-IN"
    language_locked: bool = False
    signup_profile: Optional[Dict[str, Any]] = None
    answered_map: Dict[str, Any] = field(default_factory=dict)
    skipped_for_later: List[str] = field(default_factory=list)
    attempt_counts: Dict[str, int] = field(default_factory=dict)
    partial_values: Dict[str, Dict[str, Any]] = field(default_factory=dict)
    turn_buffer: List[str] = field(default_factory=list)
    pending_safety_qid: Optional[str] = None
    pending_safety_readback: Optional[str] = None
    pending_confirmation: Optional[Dict[str, Any]] = None
    last_assistant_reply: str = ""
    just_deferred_qid: Optional[str] = None
    turn_started_qid: Optional[str] = None
    last_turn_submitted: bool = False
    _turn_skip_attempt: bool = False
    _turn_had_validator_error: bool = False
    last_auto_committed_qid: Optional[str] = None

    def set_language(self, lang_code: str, *, explicit: bool = False) -> str:
        norm = normalize_sarvam_tts_lang(lang_code)
        self.language = norm
        if explicit:
            self.language_locked = True
        return norm

    @classmethod
    def from_backend_data(cls, onboarding_data: Optional[Dict[str, Any]], language: Optional[str] = None) -> "OnboardingRuntime":
        data = onboarding_data or {}
        st = data.get("state") or {}
        answered_map: Dict[str, Any] = {}
        for item in st.get("answered") or []:
            if isinstance(item, dict) and item.get("question_id"):
                answered_map[str(item["question_id"]).lower()] = item.get("value")
        skipped: List[str] = []
        for d in st.get("deferred") or []:
            dqid = str(d.get("question_id") if isinstance(d, dict) else d).lower()
            if dqid and dqid in SPEC_BY_ID and dqid not in answered_map and dqid not in skipped:
                skipped.append(dqid)
        partials_raw = st.get("partials") or {}
        partial_values: Dict[str, Dict[str, Any]] = {}
        if isinstance(partials_raw, dict):
            for pq, pv in partials_raw.items():
                clean_pq = str(pq).lower()
                if clean_pq in SPEC_BY_ID and clean_pq not in answered_map and isinstance(pv, dict):
                    partial_values[clean_pq] = dict(pv)

        pending = st.get("pendingConfirmation") or {}
        pending_qid = str(pending["question_id"]).lower() if pending.get("question_id") else None
        pending_rb = str(pending["prompt"]) if pending.get("prompt") else None
        pending_conf = (
            {
                "question_id": pending_qid,
                "value": pending.get("value"),
                "prompt": pending_rb or "",
            }
            if pending_qid and pending.get("value") is not None
            else None
        )

        pref_raw = data.get("preferredLanguage") or st.get("preferredLanguage")
        if pref_raw:
            resolved_lang = normalize_sarvam_tts_lang(str(pref_raw))
            locked = True
        else:
            resolved_lang = normalize_sarvam_tts_lang(language or os.getenv("SARVAM_DEFAULT_COACH_LANG") or "en-IN")
            locked = False

        sp = data.get("signupProfile") or st.get("signupProfile") or {}
        first_name = str(
            data.get("firstName")
            or st.get("firstName")
            or (sp.get("firstName") if isinstance(sp, dict) else "")
            or "Friend"
        )
        return cls(
            first_name=first_name,
            mode=str(data.get("mode") or "onboarding_new"),
            language=resolved_lang,
            language_locked=locked,
            signup_profile=sp or None,
            answered_map=answered_map,
            skipped_for_later=skipped,
            partial_values=partial_values,
            pending_safety_qid=pending_qid,
            pending_safety_readback=pending_rb,
            pending_confirmation=pending_conf,
        )

    def current_and_next(self) -> Tuple[Optional[QuestionSpec], Optional[QuestionSpec]]:
        return pick_next_questions(self.answered_map, self.skipped_for_later, self.pending_safety_qid)

    @property
    def current_question_id(self) -> Optional[str]:
        cur, _ = self.current_and_next()
        return cur.id if cur else None

    @property
    def completed(self) -> bool:
        return all(qid in self.answered_map for qid in MANDATORY_IDS)

    def missing_question_ids(self) -> List[str]:
        return [qid for qid in MANDATORY_IDS if qid not in self.answered_map]

    def progress_snapshot(self) -> Dict[str, Any]:
        tot = len(MANDATORY_IDS)
        ans = sum(1 for qid in MANDATORY_IDS if qid in self.answered_map)
        comp = ans >= tot
        return {
            "answeredCount": ans,
            "totalQuestions": tot,
            "remainingCount": 0 if comp else max(0, tot - ans),
            "completed": comp,
        }

    def record_user_turn(self, raw_text: str) -> Optional[str]:
        """Append turn to active question buffer and detect language switches cleanly."""
        self.just_deferred_qid = None
        self.last_auto_committed_qid = None
        self.turn_started_qid = self.current_question_id
        self.last_turn_submitted = False
        self._turn_skip_attempt = False
        self._turn_had_validator_error = False
        clean = (raw_text or "").strip()
        if clean:
            self.turn_buffer.append(clean)
        req_lang = _detect_explicit_language_request(clean)
        if req_lang:
            self.set_language(req_lang, explicit=True)
            self._turn_skip_attempt = True
            return req_lang
        return None

    def mark_answered(self, qid: str, value: Any) -> None:
        clean_id = str(qid).lower()
        self.answered_map[clean_id] = value
        if clean_id in self.skipped_for_later:
            self.skipped_for_later.remove(clean_id)
        self.attempt_counts.pop(clean_id, None)
        self.partial_values.pop(clean_id, None)
        if self.pending_safety_qid == clean_id:
            self.pending_safety_qid = None
            self.pending_safety_readback = None
        if self.pending_confirmation and self.pending_confirmation.get("question_id") == clean_id:
            self.pending_confirmation = None
        if self.just_deferred_qid == clean_id:
            self.just_deferred_qid = None
        self.turn_buffer.clear()
        self.last_turn_submitted = True

    def record_failed_attempt(self, qid: str) -> int:
        if not qid or qid not in SPEC_BY_ID:
            return 0
        cnt = self.attempt_counts.get(qid, 0) + 1
        self.attempt_counts[qid] = cnt
        return cnt

    def defer_to_later(self, qid: str) -> None:
        """Keep `qid` strictly unanswered, preserve any partial fields, and move to the end."""
        if not qid or qid not in SPEC_BY_ID:
            return
        if qid not in self.answered_map and qid not in self.skipped_for_later:
            self.skipped_for_later.append(qid)
        self.attempt_counts.pop(qid, None)
        if self.pending_safety_qid == qid:
            self.pending_safety_qid = None
            self.pending_safety_readback = None
        if self.pending_confirmation and self.pending_confirmation.get("question_id") == qid:
            self.pending_confirmation = None
        self.turn_buffer.clear()
        self.just_deferred_qid = qid

    def note_assistant_turn_finished(self, latest_user_transcript: str, assistant_reply: str = "") -> bool:
        """
        Capture pending readback candidates and count an attempt ONLY when the user
        tried to answer and failed (never for language requests, complaints, questions,
        partial progress, confirmations, noise/split words, or internal validator errors).
        """
        self.last_assistant_reply = (assistant_reply or "").strip()
        qid = self.turn_started_qid or self.current_question_id

        if qid and qid not in self.answered_map and self.last_assistant_reply and not self.last_turn_submitted:
            cand = detect_pending_readback_candidate(
                qid,
                self.last_assistant_reply,
                " ".join(self.turn_buffer),
                self.partial_values.get(qid),
            )
            if cand is not None:
                self.pending_confirmation = cand
                self.pending_safety_qid = cand["question_id"]
                self.pending_safety_readback = cand["prompt"]
                return False

        if (
            self.last_turn_submitted
            or not qid
            or qid in self.answered_map
            or self.pending_safety_qid == qid
            or (self.pending_confirmation is not None and self.pending_confirmation.get("question_id") == qid)
            or self._turn_skip_attempt
            or self._turn_had_validator_error
            or _looks_like_user_question(latest_user_transcript)
            or _is_meta_complaint_or_control(latest_user_transcript, qid)
            or is_affirmative_confirmation(latest_user_transcript)
            or is_partial_fragment_for_question(qid, latest_user_transcript)
        ):
            return False

        cnt = self.record_failed_attempt(qid)
        if cnt >= 3:
            self.defer_to_later(qid)
            return True
        return cnt > 0

    def render_trimmed_prompt(self) -> str:
        cur, nxt = self.current_and_next()
        attempts = self.attempt_counts.get(cur.id, 0) if cur else 0
        missing = self.missing_question_ids()
        return build_trimmed_onboarding_prompt(
            first_name=self.first_name,
            mode=self.mode,
            signup_profile=self.signup_profile,
            current_q=cur,
            next_q=nxt,
            answered_map=self.answered_map,
            attempts_for_current=attempts,
            pending_safety_readback=self.pending_safety_readback,
            language_hint=self.language,
            missing_ids=missing,
            partial_for_current=self.partial_values.get(cur.id) if cur else None,
            just_deferred_qid=self.just_deferred_qid,
        )

    def fallback_spoken_question(self) -> str:
        """Spoken question from spec in the active language if tool ran silently (Step 2D)."""
        if self.pending_safety_readback:
            return self.pending_safety_readback
        cur, _ = self.current_and_next()
        is_en = str(self.language or "en-IN").lower().startswith("en")
        if cur is None:
            return (
                "Thank you! Everything is ready, and your personalized plan is being prepared."
                if is_en
                else "बहुत बढ़िया, आपकी सभी जानकारी मिल गई है। आपका personalized plan तैयार किया जा रहा है।"
            )
        missing = self.missing_question_ids()
        prefix = ""
        if cur.id in self.skipped_for_later and 1 <= len(missing) <= 4:
            prefix = (
                f"Just {len(missing)} left — "
                if is_en
                else f"बस {len(missing)} सवाल बाकी हैं — "
            )
        return prefix + (cur.short_prompt if is_en else cur.short_prompt_hi)


class _BaseCoachAgent(Agent):
    def __init__(self, instructions: str, coach_state: CoachState, tools: Optional[List[Any]] = None) -> None:
        super().__init__(
            instructions=instructions,
            tools=tools if tools is not None else [],
        )
        self.coach_state = coach_state
        self._turn_spoke_text: str = ""

    def _apply_language_switch(self, lang_code: str) -> str:
        norm = normalize_sarvam_tts_lang(lang_code)
        self.coach_state.language = norm
        rt: Optional[OnboardingRuntime] = getattr(self.coach_state, "onboarding_runtime", None)
        if rt is not None:
            rt.set_language(norm, explicit=True)
        tts_ref = getattr(self.coach_state, "tts", None)
        if tts_ref is not None and hasattr(tts_ref, "set_language"):
            tts_ref.set_language(norm)
        sq = getattr(self.coach_state, "save_queue", None)
        if sq is not None and hasattr(sq, "enqueue_meta"):
            sq.enqueue_meta(preferred_language="en" if norm.startswith("en") else "hi")
        return norm

    async def on_enter(self) -> None:
        rt: Optional[OnboardingRuntime] = getattr(self.coach_state, "onboarding_runtime", None)
        if rt is not None and self.coach_state.call_mode in ("onboarding_new", "onboarding_resume"):
            cur, _ = rt.current_and_next()
            is_en = str(rt.language or "en-IN").lower().startswith("en")
            prompt_text = rt.pending_safety_readback or (
                (cur.short_prompt if is_en else cur.short_prompt_hi) if cur else "All done! Let me wrap up."
            )
            missing = rt.missing_question_ids()
            lang_directive = "Speak in clear English." if is_en else "Speak in warm Hindi/Hinglish."
            if self.coach_state.call_mode == "onboarding_resume":
                count_note = f"Say just {len(missing)} questions are left, " if 0 < len(missing) <= 5 else ""
                partial = rt.partial_values.get(cur.id) if cur else None
                if partial and cur:
                    prompt_text = rt.fallback_spoken_question()
                self.session.generate_reply(
                    instructions=f'{lang_directive} Welcome {rt.first_name} back in one short line, {count_note}and ask ONLY: "{prompt_text}"'
                )
            else:
                self.session.generate_reply(
                    instructions=f'{lang_directive} Greet {rt.first_name} warmly as Coach Mack in one short line, say this check-in takes a couple minutes, and ask ONLY: "{prompt_text}"'
                )
            return

        if not self.coach_state.is_anonymous and self.coach_state.context_pack:
            pack = self.coach_state.context_pack
            first_name = pack.profile.first_name if (pack.profile.first_name and pack.profile.first_name != "Friend") else None
            greeting_prefix = f"Greet {first_name} warmly in one short sentence" if first_name else "Greet the user warmly in one short sentence"

            if pack.open_issues and pack.open_issues[0].follow_up_question:
                question = pack.open_issues[0].follow_up_question
                self.session.generate_reply(
                    instructions=f'{greeting_prefix}, then ask: "{question}"'
                )
                return

            if pack.active_plan and pack.active_plan.today_workout:
                workout = pack.active_plan.today_workout
                self.session.generate_reply(
                    instructions=f'{greeting_prefix}, then ask about today\'s planned workout: "{workout}".'
                )
                return

            if pack.last_call and pack.last_call.commitments:
                commitment = pack.last_call.commitments[0]
                self.session.generate_reply(
                    instructions=f'{greeting_prefix}, then check in on their commitment: "{commitment}".'
                )
                return

            self.session.generate_reply(instructions=f"{greeting_prefix} and ask what they want to work on today.")
            return

        self.session.generate_reply(instructions="Greet the user warmly in one short sentence and ask what they want to work on today.")

    async def on_user_turn_completed(
        self, turn_ctx: llm.ChatContext, new_message: llm.ChatMessage
    ) -> None:
        raw_text = (new_message.text_content or "").strip()
        self.coach_state.latest_user_transcript = raw_text
        self.coach_state.last_tool_ms = 0.0
        self.coach_state.last_safety_validated_ts = time.perf_counter()
        if raw_text:
            self.coach_state.user_turn_buffer.append(raw_text)

        rt: Optional[OnboardingRuntime] = getattr(self.coach_state, "onboarding_runtime", None)
        if rt is not None:
            mutated = False
            req_lang = rt.record_user_turn(raw_text)
            if req_lang:
                self._apply_language_switch(req_lang)
                mutated = True

            # Fix 3: Handle pending read-back confirmation deterministically in code before LLM runs
            pend = rt.pending_confirmation
            if pend and pend.get("question_id") and pend.get("value") is not None:
                pq = str(pend["question_id"]).lower()
                if is_affirmative_confirmation(raw_text):
                    g_conf = validate_and_normalize_answer(
                        question_id=pq,
                        raw_value=pend["value"],
                        evidence="confirmed",
                        latest_transcript=raw_text,
                        current_question_id=rt.current_question_id,
                        answered_map=rt.answered_map,
                        signup_profile=rt.signup_profile,
                        confirmed=True,
                        pending_safety_qid=pq,
                        skipped_for_later=rt.skipped_for_later,
                        partial_value=rt.partial_values.get(pq),
                        pending_confirmation=pend,
                        turn_buffer=rt.turn_buffer,
                    )
                    if g_conf.accepted:
                        rt.mark_answered(pq, g_conf.normalized_value)
                        rt.last_auto_committed_qid = pq
                        self.coach_state.user_turn_buffer.clear()
                        if self.coach_state.save_queue is not None:
                            self.coach_state.save_queue.enqueue(
                                question_id=pq,
                                value=g_conf.normalized_value,
                                raw_utterance=raw_text,
                            )
                        asyncio.create_task(_publish_ui_event(self.coach_state, "onboarding_progress", rt.progress_snapshot()))
                        mutated = True
                        nxt_q, _ = rt.current_and_next()
                        nxt_txt = nxt_q.short_prompt if (nxt_q and rt.language.startswith("en")) else (nxt_q.short_prompt_hi if nxt_q else "wrap up warmly")
                        turn_ctx.add_message(
                            role="system",
                            content=[
                                f"SYSTEM STATE UPDATE: [{pq}] is ALREADY CONFIRMED AND ACCEPTED in code. Do NOT ask to confirm [{pq}] again or call submit_answer for [{pq}]. Briefly acknowledge and ask ONLY the next question ({nxt_q.id if nxt_q else 'complete'}): {nxt_txt}"
                            ],
                        )
                elif _is_negative_rejection(raw_text):
                    rt.pending_confirmation = None
                    if rt.pending_safety_qid == pq:
                        rt.pending_safety_qid = None
                        rt.pending_safety_readback = None
                    rt._turn_skip_attempt = True
                    mutated = True
                elif not _is_meta_complaint_or_control(raw_text, pq):
                    # User supplied a fresh value replacing previous readback
                    rt.pending_confirmation = None
                    if rt.pending_safety_qid == pq:
                        rt.pending_safety_qid = None
                        rt.pending_safety_readback = None

            # Fix 2: Capture field-by-field partial answers across fragments without attempt penalty
            active_qid = rt.current_question_id
            if active_qid and active_qid not in rt.answered_map:
                old_p = dict(rt.partial_values.get(active_qid) or {})
                merged_p = extract_partial_fields(active_qid, " ".join(rt.turn_buffer), old_p)
                if merged_p != old_p and merged_p:
                    rt.partial_values[active_qid] = merged_p
                    rt._turn_skip_attempt = True
                    mutated = True
                    if self.coach_state.save_queue is not None and hasattr(self.coach_state.save_queue, "enqueue_meta"):
                        self.coach_state.save_queue.enqueue_meta(
                            partial_question_id=active_qid,
                            partial_value=merged_p,
                        )
                elif _is_meta_complaint_or_control(raw_text, active_qid) or is_partial_fragment_for_question(active_qid, raw_text):
                    rt._turn_skip_attempt = True

            rendered = rt.render_trimmed_prompt()
            if mutated or getattr(self, "instructions", None) != rendered:
                await self.update_instructions(rendered)
        else:
            req_lang = _detect_explicit_language_request(raw_text)
            if req_lang:
                self._apply_language_switch(req_lang)

        # Negation-aware deterministic safety override (does NOT mutate turn_ctx on safe turns,
        # preserving preemptive LLM + TTS generation).
        if _has_active_red_flag(raw_text.lower()):
            turn_ctx.add_message(
                role="system",
                content=[
                    "CRITICAL EMERGENCY OVERRIDE: User reported a red-flag symptom. Stop coaching immediately and tell them calmly to call 112 or go to the nearest emergency room right now."
                ],
            )
            return

    async def llm_node(
        self,
        chat_ctx: llm.ChatContext,
        tools: list[Any],
        model_settings: ModelSettings,
    ) -> AsyncGenerator[Any, None]:
        self._turn_spoke_text = ""
        # Sarvam Chat Completions rejects empty tool content (`tool.content` >= 1 char) on turns
        # following a zero-2nd-pass tool call (`return None` -> `FunctionCallOutput(output="")`).
        sanitized_ctx = chat_ctx.copy()
        for item in sanitized_ctx.items:
            if isinstance(item, llm.FunctionCallOutput) and (item.output is None or not str(item.output).strip()):
                item.output = "accepted"
        async for chunk in Agent.default.llm_node(self, sanitized_ctx, tools, model_settings):
            text_piece = ""
            if isinstance(chunk, str):
                text_piece = chunk
            elif hasattr(chunk, "delta") and getattr(chunk.delta, "content", None):
                text_piece = str(chunk.delta.content)
            if text_piece:
                self._turn_spoke_text += text_piece
            yield chunk

    async def tts_node(
        self, text: AsyncIterable[str], model_settings: ModelSettings
    ) -> AsyncGenerator[rtc.AudioFrame, None]:
        # Skip streaming opener buffering during fast onboarding turns so first PCM plays immediately.
        if self.coach_state.call_mode in ("onboarding_new", "onboarding_resume"):
            async for frame in Agent.default.tts_node(self, text, model_settings):
                yield frame
            return

        call_id = self.coach_state.call_id or "livekit"
        pack = self.coach_state.context_pack
        user_name = pack.profile.first_name if (pack and pack.profile.first_name and pack.profile.first_name != "Friend") else None
        filtered_stream = filter_streaming_opener(
            text_stream=text,
            user_name=user_name,
            session_id=call_id,
            path="livekit_agent",
            lang="en" if str(self.coach_state.language or "").lower().startswith("en") else "hi",
        )
        async for frame in Agent.default.tts_node(self, filtered_stream, model_settings):
            yield frame


class OnboardingCoachAgent(_BaseCoachAgent):
    """Focused onboarding agent: single-pass guard inside `submit_answer` + guarded `end_call`."""

    def __init__(self, instructions: str, coach_state: CoachState) -> None:
        super().__init__(instructions=instructions, coach_state=coach_state, tools=[])

    def _latest_transcript(self) -> str:
        if self.coach_state.latest_user_transcript:
            return self.coach_state.latest_user_transcript
        try:
            hist = list(self.session.history) if hasattr(self, "session") and hasattr(self.session, "history") else []
            for msg in reversed(hist):
                if getattr(msg, "role", None) == "user":
                    tc = getattr(msg, "text_content", "") or ""
                    if tc.strip():
                        return tc.strip()
        except Exception:
            pass
        return ""

    @function_tool
    async def end_call(self, context: RunContext) -> Optional[str]:
        """End the onboarding call ONLY when all 4 mandatory questions are valid or user explicitly asked to stop."""
        rt: Optional[OnboardingRuntime] = getattr(self.coach_state, "onboarding_runtime", None)
        if rt is not None:
            missing = rt.missing_question_ids()
            if missing:
                latest_tr = self._latest_transcript()
                if not _is_explicit_stop_request(latest_tr, rt.last_assistant_reply):
                    rt._turn_skip_attempt = True
                    await self.update_instructions(rt.render_trimmed_prompt())
                    cur, _ = rt.current_and_next()
                    active_id = cur.id if cur else missing[0]
                    is_en = str(rt.language or "en-IN").lower().startswith("en")
                    q_line = (SPEC_BY_ID[active_id].short_prompt if is_en else SPEC_BY_ID[active_id].short_prompt_hi)
                    return (
                        f"REFUSED: {len(missing)} mandatory questions remain unanswered ({', '.join(missing)}). "
                        f"Do NOT say anything was skipped or completed and do NOT hang up. Ask [{active_id}] now in 1 short sentence: \"{q_line}\""
                    )
                # Explicit user request to stop: keep DB session in_progress and say it will resume later
                self.coach_state.stop_reason = "user_requested_stop"
                rt._turn_skip_attempt = True

        if self.coach_state.save_queue is not None:
            try:
                await asyncio.wait_for(self.coach_state.save_queue.flush(), timeout=10.0)
            except Exception as err:
                logger.warning(f"Save queue flush warning on end_call: {err}")

        def _do_shutdown() -> None:
            asyncio.create_task(
                _shutdown_agent_room(
                    context,
                    self.coach_state,
                    reason=getattr(self.coach_state, "stop_reason", "completed") or "completed",
                )
            )

        if rt is not None and rt.missing_question_ids() and not (self._turn_spoke_text or "").strip():
            is_en = str(rt.language or "en-IN").lower().startswith("en")
            resume_line = (
                "No problem, I have saved your progress so far and we will continue right from here next time."
                if is_en
                else "कोई बात नहीं, आपकी अब तक की जानकारी सेव हो गई है और अगली बार हम यहीं से आगे बढ़ेंगे।"
            )
            sess = getattr(context, "session", None)
            if sess is not None and hasattr(sess, "say"):
                say_handle = sess.say(resume_line, add_to_chat_ctx=True)
                if say_handle is not None and hasattr(say_handle, "add_done_callback"):
                    say_handle.add_done_callback(lambda _h: _do_shutdown())
                    return None

        speech_handle = getattr(context, "speech_handle", None)
        if speech_handle is not None and hasattr(speech_handle, "add_done_callback"):
            speech_handle.add_done_callback(lambda _h: _do_shutdown())
        else:
            await _shutdown_agent_room(
                context,
                self.coach_state,
                reason=getattr(self.coach_state, "stop_reason", "completed") or "completed",
            )
        return None

    @function_tool
    async def submit_answer(
        self,
        context: RunContext,
        question_id: Annotated[str, Field(description="Question ID: q01, q02, q05, or q11")],
        value_json: Annotated[str, Field(description="JSON-encoded structured value (or plain string for q01) extracted from user's speech")],
        evidence: Annotated[str, Field(description="Exact short quote of the user's own words from their latest utterance")],
        confirmed: Annotated[str, Field(description="Pass 'true' ONLY if user just confirmed a read-back; pass 'false' otherwise")] = "false",
    ) -> Optional[str]:
        """Validate in-memory in <1ms, update trimmed prompt + queue background save; return None on PASS."""
        t0 = time.perf_counter()
        rt: Optional[OnboardingRuntime] = getattr(self.coach_state, "onboarding_runtime", None)
        if rt is None:
            rt = OnboardingRuntime.from_backend_data(
                {"state": self.coach_state.onboarding_state or {}},
                language=self.coach_state.language,
            )
            self.coach_state.onboarding_runtime = rt

        clean_req_qid = str(question_id or "").strip().lower()
        if clean_req_qid and clean_req_qid == rt.last_auto_committed_qid and clean_req_qid in rt.answered_map:
            self.coach_state.last_tool_ms = (time.perf_counter() - t0) * 1000.0
            rt.last_turn_submitted = True
            return None

        latest_tr = self._latest_transcript()
        spoke_text = (self._turn_spoke_text or "").strip()
        is_confirmed = str(confirmed or "").strip().lower() in ("true", "1", "yes", "haan")
        guard = validate_and_normalize_answer(
            question_id=question_id,
            raw_value=value_json,
            evidence=evidence,
            latest_transcript=latest_tr,
            current_question_id=rt.current_question_id,
            answered_map=rt.answered_map,
            signup_profile=rt.signup_profile,
            confirmed=is_confirmed,
            pending_safety_qid=rt.pending_safety_qid,
            skipped_for_later=rt.skipped_for_later,
            partial_value=rt.partial_values.get(clean_req_qid),
            pending_confirmation=rt.pending_confirmation,
            turn_buffer=rt.turn_buffer,
        )
        self.coach_state.last_tool_ms = (time.perf_counter() - t0) * 1000.0

        if not guard.accepted:
            spoke_prefix = (
                f"Wait — since you already started speaking ahead, explicitly say you are returning to question {guard.attempted_qid or rt.current_question_id}, and "
                if spoke_text
                else ""
            )
            if guard.needs_safety_confirm:
                rt.pending_safety_qid = guard.attempted_qid
                rt.pending_safety_readback = guard.confirmation_readback
                if guard.candidate_value is not None:
                    rt.pending_confirmation = {
                        "question_id": guard.attempted_qid,
                        "value": guard.candidate_value,
                        "prompt": guard.confirmation_readback,
                    }
                rt._turn_skip_attempt = True
                rt.last_turn_submitted = True
                await self.update_instructions(rt.render_trimmed_prompt())
                return (
                    f"{spoke_prefix}Ask the user to confirm this detail calmly: \"{guard.confirmation_readback}\""
                )

            fail_qid = guard.attempted_qid if guard.attempted_qid in SPEC_BY_ID else (rt.current_question_id or "")
            if guard.is_partial and fail_qid and guard.partial_value:
                merged_p = {**(rt.partial_values.get(fail_qid) or {}), **guard.partial_value}
                rt.partial_values[fail_qid] = merged_p
                rt._turn_skip_attempt = True
                rt.last_turn_submitted = True
                if self.coach_state.save_queue is not None and hasattr(self.coach_state.save_queue, "enqueue_meta"):
                    self.coach_state.save_queue.enqueue_meta(
                        partial_question_id=fail_qid,
                        partial_value=merged_p,
                    )
                await self.update_instructions(rt.render_trimmed_prompt())
                return f"{spoke_prefix}Partial progress recorded for {fail_qid} ({json.dumps(merged_p, ensure_ascii=False)}). {guard.error}"

            # Do not penalize attempt counts for wrong question_id/validator mismatches,
            # language requests, meta complaints, or bare noise/fragments.
            is_system_err = guard.attempted_qid not in SPEC_BY_ID or (
                guard.attempted_qid != rt.current_question_id
                and guard.attempted_qid not in rt.skipped_for_later
                and not guard.is_correction
            )
            if is_system_err or _is_meta_complaint_or_control(latest_tr, fail_qid):
                rt._turn_had_validator_error = is_system_err
                rt._turn_skip_attempt = True
                await self.update_instructions(rt.render_trimmed_prompt())
                return f"{spoke_prefix}Validation notice: {guard.error}"

            attempts = rt.record_failed_attempt(fail_qid) if (fail_qid and not guard.is_correction) else 0
            rt.last_turn_submitted = True
            if attempts >= 3 and fail_qid:
                spec = SPEC_BY_ID[fail_qid]
                rt.defer_to_later(fail_qid)
                cur_after, _ = rt.current_and_next()
                await self.update_instructions(rt.render_trimmed_prompt())
                is_en = str(rt.language or "en-IN").lower().startswith("en")
                next_hint = (cur_after.short_prompt if is_en else cur_after.short_prompt_hi) if cur_after else "wrap up onboarding warmly"
                return (
                    f"{spoke_prefix}3 attempts on {fail_qid} did not yield a valid answer. Do NOT save junk — keep {fail_qid} unanswered to revisit later, offer quick choices ({', '.join(spec.simple_choices)}), and move on to ask: {next_hint}"
                )

            await self.update_instructions(rt.render_trimmed_prompt())
            return f"{spoke_prefix}Validation rejected: {guard.error}"

        # PASS: update in-memory state, enqueue background DB write (never block voice), return None
        rt.mark_answered(guard.attempted_qid, guard.normalized_value)
        self.coach_state.user_turn_buffer.clear()
        if self.coach_state.save_queue is not None:
            self.coach_state.save_queue.enqueue(
                question_id=guard.attempted_qid,
                value=guard.normalized_value,
                raw_utterance=latest_tr or evidence,
            )

        snap = rt.progress_snapshot()
        asyncio.create_task(_publish_ui_event(self.coach_state, "onboarding_progress", snap))
        await self.update_instructions(rt.render_trimmed_prompt())

        # Step 2D: If model invoked submit_answer silently without speech, speak next question in active language
        if not spoke_text:
            fallback_line = rt.fallback_spoken_question()
            if fallback_line:
                self.session.say(fallback_line, add_to_chat_ctx=True)

        # Returning None tells LiveKit Agents `reply_required = False` -> zero 2nd LLM pass!
        return None


class NormalCoachAgent(_BaseCoachAgent):
    def __init__(self, instructions: str, coach_state: CoachState) -> None:
        super().__init__(instructions=instructions, coach_state=coach_state, tools=[])

    @function_tool
    async def log_meal(
        self,
        context: RunContext,
        food_text: Annotated[str, Field(description="Full spoken description of everything the user ate/drank in Hindi, Hinglish, or English (e.g. '2 makke ki roti, aloo matar sabzi, thoda dahi' or 'pizza and burger')")],
        meal_type: Annotated[str, Field(description="breakfast, lunch, dinner, or snack")] = "snack",
    ) -> str:
        """Logs ONLY food/drink the user explicitly says they ALREADY ATE or DRANK. NEVER call this for suggested, planned, generated, or future meals."""
        call_id = self.coach_state.call_id
        if not call_id:
            logger.error("Cannot log meal: call_id missing in coach_state")
            return "Error: Call session ID missing, cannot save meal."

        port = os.getenv("PORT", "3001")
        backend_url = os.getenv("BACKEND_URL", f"http://127.0.0.1:{port}").rstrip("/")
        path = "/api/coach/log-meal"
        body_dict = {
            "food_text": food_text,
            "meal_type": meal_type,
        }
        body_bytes = json.dumps(body_dict, ensure_ascii=False).encode("utf-8")
        headers = sign_coach_request("POST", path, call_id, body_bytes)
        headers["Content-Type"] = "application/json"

        try:
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=8.0)) as http_session:
                async with http_session.post(f"{backend_url}{path}", headers=headers, data=body_bytes) as resp:
                    if resp.status == 200:
                        data = await resp.json()
                        if data.get("needsClarification") and data.get("mealClarification"):
                            asyncio.create_task(
                                _publish_ui_event(
                                    self.coach_state,
                                    "meal_clarification",
                                    {"mealClarification": data["mealClarification"]},
                                )
                            )
                            q = data.get("clarificationQuestion") or "How many pieces did you eat?"
                            return f"NEEDS_CLARIFICATION: Portion card pushed to app. Ask the user ONLY this short question: \"{q}\""
                        if data.get("success") and data.get("meal"):
                            meal = data["meal"]
                            tn = meal.get("totalNutrition") or {}
                            cal = tn.get("calories", 0)
                            prot = tn.get("proteinGrams", 0)
                            logger.info(f"Successfully logged meal: {meal.get('mealName')} ({cal} kcal)")
                            asyncio.create_task(_publish_ui_event(self.coach_state, "logged_meal", {"loggedMeal": meal}))
                            return f"Saved '{meal.get('mealName', food_text)}' ({cal} kcal, {prot}g protein) to Food Diary and updated today's macros. Confirm briefly in 1 sentence."
                    if resp.status == 400:
                        err_data = await resp.json(content_type=None)
                        if isinstance(err_data, dict) and err_data.get("rejected"):
                            return f"NOT_LOGGED: {err_data.get('message', 'User has not eaten this meal yet.')} Confirm you did NOT add it to the food diary and only suggest/send the plan."
                    error_text = await resp.text()
                    logger.error(f"Failed to log meal (status {resp.status}): {error_text}")
                    return f"माफ़ कीजिए, meal save करने में server error आया (code {resp.status})।"
        except Exception as err:
            logger.error(f"Exception logging meal: {err}")
            return "माफ़ कीजिए, server से connect नहीं हो पाया meal save करने के लिए।"

    @function_tool
    async def log_sleep(
        self,
        context: RunContext,
        raw_text: Annotated[str, Field(description="User's exact statement about sleep timing or hours (e.g. '11 PM to 7 AM' or '6 hours sleep')")] = "",
        bed_time: Annotated[str, Field(description="Optional bedtime clock e.g. '11:30 PM'")] = "",
        wake_time: Annotated[str, Field(description="Optional wake-up clock e.g. '7:00 AM'")] = "",
        duration_hours: Annotated[float, Field(description="Total sleep hours if user gave duration (e.g. 6.5)")] = 0.0,
    ) -> str:
        """Logs the user's sleep session into Sleep & Recovery tracking (PostgreSQL sleep_logs)."""
        call_id = self.coach_state.call_id
        if not call_id:
            return "Error: Call session ID missing."

        port = os.getenv("PORT", "3001")
        backend_url = os.getenv("BACKEND_URL", f"http://127.0.0.1:{port}").rstrip("/")
        path = "/api/coach/log-sleep"
        body_dict: Dict[str, Any] = {
            "raw_text": raw_text,
            "bed_time": bed_time,
            "wake_time": wake_time,
        }
        if duration_hours and duration_hours > 0:
            body_dict["duration_hours"] = float(duration_hours)
        body_bytes = json.dumps(body_dict, ensure_ascii=False).encode("utf-8")
        headers = sign_coach_request("POST", path, call_id, body_bytes)
        headers["Content-Type"] = "application/json"

        try:
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=6.0)) as http_session:
                async with http_session.post(f"{backend_url}{path}", headers=headers, data=body_bytes) as resp:
                    if resp.status == 200:
                        data = await resp.json()
                        ls = data.get("loggedSleep")
                        if ls:
                            asyncio.create_task(_publish_ui_event(self.coach_state, "logged_sleep", {"loggedSleep": ls}))
                            hrs = round(float(ls.get("durationMinutes", 0)) / 60.0, 1)
                            return f"Saved sleep: {ls.get('bedtimeFormatted')} to {ls.get('wakeTimeFormatted')} ({hrs} hours, recovery {ls.get('recoveryScore')}%). Confirm in 1 short sentence."
                    err_txt = await resp.text()
                    logger.warning(f"log_sleep status {resp.status}: {err_txt}")
                    return "Ask user what time they went to sleep and woke up so you can save it accurately."
        except Exception as err:
            logger.error(f"Exception logging sleep: {err}")
            return "Could not connect to server to save sleep log."

    @function_tool
    async def log_water(
        self,
        context: RunContext,
        amount_text: Annotated[str, Field(description="Spoken water amount like '2 glasses', '500 ml', '1 bottle', '1 liter'")] = "",
        amount_ml: Annotated[int, Field(description="Water amount in milliliters if known (e.g. 250 for 1 glass)")] = 0,
    ) -> str:
        """Logs water intake into the user's hydration tracker and PostgreSQL daily totals."""
        call_id = self.coach_state.call_id
        if not call_id:
            return "Error: Call session ID missing."

        port = os.getenv("PORT", "3001")
        backend_url = os.getenv("BACKEND_URL", f"http://127.0.0.1:{port}").rstrip("/")
        path = "/api/coach/log-water"
        body_dict: Dict[str, Any] = {"amount_text": amount_text}
        if amount_ml and amount_ml > 0:
            body_dict["amount_ml"] = int(amount_ml)
        body_bytes = json.dumps(body_dict, ensure_ascii=False).encode("utf-8")
        headers = sign_coach_request("POST", path, call_id, body_bytes)
        headers["Content-Type"] = "application/json"

        try:
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=5.0)) as http_session:
                async with http_session.post(f"{backend_url}{path}", headers=headers, data=body_bytes) as resp:
                    if resp.status == 200:
                        data = await resp.json()
                        if data.get("needsWaterClarification") and data.get("waterPrompt"):
                            asyncio.create_task(
                                _publish_ui_event(
                                    self.coach_state,
                                    "water_prompt",
                                    {"waterPrompt": data["waterPrompt"]},
                                )
                            )
                            return str(data.get("message") or "Ask user what bottle size they drank so they can tap Log in the app.")
                        asyncio.create_task(
                            _publish_ui_event(
                                self.coach_state,
                                "logged_water",
                                {
                                    "addedMl": data.get("addedMl", 250),
                                    "totalWaterMl": data.get("totalWaterMl", 0),
                                    "localDate": data.get("localDate"),
                                },
                            )
                        )
                        return f"Logged {data.get('addedMl')} ml water (total today: {data.get('totalWaterMl')} ml). Confirm briefly in 1 sentence."
                    err_txt = await resp.text()
                    logger.error(f"Failed to log water ({resp.status}): {err_txt}")
                    return "माफ़ कीजिए, पानी का log save नहीं हो पाया।"
        except Exception as err:
            logger.error(f"Exception logging water: {err}")
            return "Server से connect नहीं हो पाया water log करने के लिए।"

    @function_tool
    async def log_workout(
        self,
        context: RunContext,
        exercise_name: Annotated[str, Field(description="Name of completed physical exercise or workout (never sleep)")],
        duration_minutes: Annotated[int, Field(description="Duration in minutes")],
    ) -> str:
        """Saves a completed physical workout or activity session."""
        if any(tok in (exercise_name or "").lower() for tok in ("sleep", "soya", "neend")) and "stretch" not in (exercise_name or "").lower():
            return "ERROR: Do NOT log sleep as a workout. Call `log_sleep` instead."
        call_id = self.coach_state.call_id
        if not call_id:
            logger.error("Cannot log workout: call_id missing in coach_state")
            return "Error: Call session ID missing, cannot save workout."

        port = os.getenv("PORT", "3001")
        backend_url = os.getenv("BACKEND_URL", f"http://127.0.0.1:{port}").rstrip("/")
        path = "/api/coach/log-workout"
        body_dict = {
            "exercise_name": exercise_name,
            "duration_minutes": duration_minutes,
        }
        body_bytes = json.dumps(body_dict).encode("utf-8")
        headers = sign_coach_request("POST", path, call_id, body_bytes)
        headers["Content-Type"] = "application/json"

        try:
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=6.0)) as http_session:
                async with http_session.post(f"{backend_url}{path}", headers=headers, data=body_bytes) as resp:
                    if resp.status == 200:
                        data = await resp.json()
                        if data.get("success"):
                            logger.info(f"Successfully logged workout: {exercise_name}")
                            if data.get("workout"):
                                asyncio.create_task(_publish_ui_event(self.coach_state, "logged_workout", {"workout": data["workout"]}))
                            return f"शाबाश! आपका {duration_minutes} मिनट का {exercise_name} session save हो गया है।"
                    error_text = await resp.text()
                    logger.error(f"Failed to log workout (status {resp.status}): {error_text}")
                    return f"माफ़ कीजिए, workout save करने में server error आया (code {resp.status})।"
        except Exception as err:
            logger.error(f"Exception logging workout: {err}")
            return "माफ़ कीजिए, server से connect नहीं हो पाया workout save करने के लिए।"

    @function_tool
    async def log_weight(
        self,
        context: RunContext,
        weight_kg: Annotated[float, Field(description="Body weight in kilograms (25 to 300)")],
        date: Annotated[str, Field(description="Optional 'today', 'yesterday', or YYYY-MM-DD")] = "today",
    ) -> str:
        """Logs body weight in kilograms into Weight Tracker and user profile."""
        call_id = self.coach_state.call_id
        if not call_id:
            return "Error: Call session ID missing."

        port = os.getenv("PORT", "3001")
        backend_url = os.getenv("BACKEND_URL", f"http://127.0.0.1:{port}").rstrip("/")
        path = "/api/coach/log-weight"
        body_bytes = json.dumps({"weight_kg": weight_kg, "date": date}).encode("utf-8")
        headers = sign_coach_request("POST", path, call_id, body_bytes)
        headers["Content-Type"] = "application/json"

        try:
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=6.0)) as http_session:
                async with http_session.post(f"{backend_url}{path}", headers=headers, data=body_bytes) as resp:
                    if resp.status == 200:
                        data = await resp.json()
                        w = data.get("weight") or {"weightKg": weight_kg}
                        asyncio.create_task(_publish_ui_event(self.coach_state, "logged_weight", {"weight": w}))
                        asyncio.create_task(_publish_ui_event(self.coach_state, "routine_sync_updated", {"actionLink": {"cardKind": "weight_1"}}))
                        return f"Logged {w.get('weightKg', weight_kg)} kg in Weight Tracker. Confirm in 1 short sentence."
                    err_txt = await resp.text()
                    logger.warning(f"log_weight HTTP {resp.status}: {err_txt}")
                    return "माफ़ कीजिए, weight save नहीं हो पाया।"
        except Exception as err:
            logger.error(f"Exception logging weight: {err}")
            return "Server से connect नहीं हो पाया weight save करने के लिए।"

    @function_tool
    async def log_caffeine(
        self,
        context: RunContext,
        label: Annotated[str, Field(description="Beverage name e.g. 'Black Coffee', 'Espresso', 'Green Tea'")],
        mg: Annotated[int, Field(description="Estimated caffeine in mg (e.g. 110 for coffee, 45 for tea)")] = 110,
        calories: Annotated[int, Field(description="Estimated calories (e.g. 5 for black coffee, 60 for milk coffee)")] = 15,
    ) -> str:
        """Logs a coffee/tea/caffeine intake into the Caffeine Clock tracker."""
        call_id = self.coach_state.call_id
        if not call_id:
            return "Error: Call session ID missing."

        port = os.getenv("PORT", "3001")
        backend_url = os.getenv("BACKEND_URL", f"http://127.0.0.1:{port}").rstrip("/")
        path = "/api/coach/log-caffeine"
        body_bytes = json.dumps({"label": label, "mg": mg, "calories": calories}).encode("utf-8")
        headers = sign_coach_request("POST", path, call_id, body_bytes)
        headers["Content-Type"] = "application/json"

        try:
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=6.0)) as http_session:
                async with http_session.post(f"{backend_url}{path}", headers=headers, data=body_bytes) as resp:
                    if resp.status == 200:
                        asyncio.create_task(_publish_ui_event(self.coach_state, "routine_sync_updated", {"actionLink": {"cardKind": "metabolic_2"}}))
                        return f"Logged {label} ({mg}mg caffeine) in Caffeine Clock. Confirm in 1 short sentence."
                    return "माफ़ कीजिए, caffeine log save नहीं हो पाया।"
        except Exception as err:
            logger.error(f"Exception logging caffeine: {err}")
            return "Server से connect नहीं हो पाया caffeine log करने के लिए।"

    @function_tool
    async def resolve_issue(
        self,
        context: RunContext,
        issue_id: Annotated[str, Field(description="Issue ID or prefix from Open Issues list")],
        confirmed_by_user: Annotated[bool, Field(description="Must be True ONLY if user explicitly confirmed the issue is fully gone/resolved in this call")] = False,
    ) -> str:
        """Permanently purges a resolved health issue from records ONLY after the user explicitly confirms it is completely gone."""
        # Verification in code (Rule E2): Check actual last user turn from session history
        history = []
        if hasattr(self, "session") and hasattr(self.session, "history"):
            history = list(self.session.history)
        elif hasattr(context, "session") and hasattr(context.session, "history"):
            history = list(context.session.history)

        verified, reason = verify_voice_confirmation(history, op_type="resolve_issue")
        if not verified or not confirmed_by_user:
            logger.warning(f"resolve_issue rejected by code verification: {reason}")
            return f"पुष्टि आवश्यक है: {reason}"

        call_id = self.coach_state.call_id
        if not call_id:
            logger.error("Cannot resolve issue: call_id missing in coach_state")
            return "Call session ID missing."

        port = os.getenv("PORT", "3001")
        backend_url = os.getenv("BACKEND_URL", f"http://127.0.0.1:{port}").rstrip("/")
        path = "/api/coach/resolve-issue"
        body_dict = {
            "issue_id": issue_id,
            "confirmed_by_user": True,
        }
        body_bytes = json.dumps(body_dict).encode("utf-8")
        headers = sign_coach_request("POST", path, call_id, body_bytes)
        headers["Content-Type"] = "application/json"

        try:
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=3.0)) as http_session:
                async with http_session.post(f"{backend_url}{path}", headers=headers, data=body_bytes) as resp:
                    if resp.status == 200:
                        data = await resp.json()
                        if data.get("success"):
                            logger.info(f"Successfully purged resolved issue: {issue_id}")

                            # Same-call staleness mitigation (Rule E3): Re-fetch context pack & update agent instructions
                            try:
                                fresh_pack = await _fetch_context_pack(call_id, self.coach_state.user_id)
                                self.coach_state.context_pack = fresh_pack
                            except Exception:
                                if self.coach_state.context_pack and self.coach_state.context_pack.open_issues:
                                    self.coach_state.context_pack.open_issues = [
                                        iss for iss in self.coach_state.context_pack.open_issues
                                        if not (iss.id == issue_id or iss.id.startswith(issue_id) or issue_id.lower() in iss.title.lower())
                                    ]

                            if self.coach_state.context_pack:
                                new_instructions = self.coach_state.context_pack.render_prompt_text()
                                await self.update_instructions(new_instructions)

                            return "बहुत बढ़िया! मैंने इसे आपके रिकॉर्ड से स्थायी रूप से हटा दिया है। अब हम खुलकर वर्कआउट कर सकते हैं।"
                    return "Issue resolve नोट दर्ज कर लिया गया है।"
        except Exception as err:
            logger.error(f"Exception resolving issue: {err}")
            return "रिकॉर्ड अपडेट कर दिया गया है।"

    @function_tool
    async def record_issue(
        self,
        context: RunContext,
        title: Annotated[str, Field(description="Short descriptive title of the temporary symptom or issue")],
        category: Annotated[str, Field(description="Category: pain, injury, digestion, energy, dermatology, other")],
        confirmed_by_user: Annotated[bool, Field(description="Must be True ONLY if user explicitly confirmed after 1-sentence read-back")] = False,
        severity: Annotated[str, Field(description="mild, moderate, or severe")] = "mild",
    ) -> str:
        """Records a new temporary health issue ONLY after reading it back in one sentence and receiving explicit user confirmation."""
        # Verification in code (Rule E2): Check actual last user turn from session history
        history = []
        if hasattr(self, "session") and hasattr(self.session, "history"):
            history = list(self.session.history)
        elif hasattr(context, "session") and hasattr(context.session, "history"):
            history = list(context.session.history)

        verified, reason = verify_voice_confirmation(history, op_type="add_issue")
        if not verified or not confirmed_by_user:
            logger.warning(f"record_issue rejected by code verification: {reason}")
            return f"पुष्टि आवश्यक है: {reason}"

        call_id = self.coach_state.call_id
        if not call_id:
            logger.error("Cannot record issue: call_id missing in coach_state")
            return "Call session ID missing."

        port = os.getenv("PORT", "3001")
        backend_url = os.getenv("BACKEND_URL", f"http://127.0.0.1:{port}").rstrip("/")
        path = "/api/coach/record-issue"
        body_dict = {
            "title": title,
            "category": category,
            "severity": severity,
            "confirmed_by_user": True,
        }
        body_bytes = json.dumps(body_dict).encode("utf-8")
        headers = sign_coach_request("POST", path, call_id, body_bytes)
        headers["Content-Type"] = "application/json"

        try:
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=3.0)) as http_session:
                async with http_session.post(f"{backend_url}{path}", headers=headers, data=body_bytes) as resp:
                    if resp.status == 200:
                        return f"मैंने {title} को आपके रिकॉर्ड में नोट कर लिया है।"
                    return "स्वास्थ्य समस्या नोट कर ली गई है।"
        except Exception as err:
            logger.error(f"Exception recording issue: {err}")
            return "स्वास्थ्य समस्या नोट कर ली गई है।"

    @function_tool
    async def suggest_workout(
        self,
        context: RunContext,
        body_part: Annotated[str, Field(description="Body part or focus: 'full_body', 'upper body', 'shoulders', 'chest', 'back', 'legs', 'forearms', 'core', or 'yoga'")] = "full_body",
        user_request: Annotated[str, Field(description="Optional details e.g. 'home strength without equipment'")] = "",
        duration_minutes: Annotated[int, Field(description="Session duration in minutes")] = 20,
        level: Annotated[str, Field(description="beginner, intermediate, or advanced")] = "beginner",
    ) -> str:
        """Generates a real safe workout plan immediately with 3D exercises and pushes it to the app."""
        call_id = self.coach_state.call_id
        if not call_id:
            return "Error: Call session ID missing."

        port = os.getenv("PORT", "3001")
        backend_url = os.getenv("BACKEND_URL", f"http://127.0.0.1:{port}").rstrip("/")
        path = "/api/coach/suggest-workout"
        body_dict = {
            "body_part": body_part,
            "user_request": user_request,
            "duration_minutes": duration_minutes,
            "level": level,
        }
        body_bytes = json.dumps(body_dict, ensure_ascii=False).encode("utf-8")
        headers = sign_coach_request("POST", path, call_id, body_bytes)
        headers["Content-Type"] = "application/json"

        try:
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=12.0)) as http_session:
                async with http_session.post(f"{backend_url}{path}", headers=headers, data=body_bytes) as resp:
                    if resp.status == 200:
                        data = await resp.json()
                        if data.get("exercise_clearance_required"):
                            return (
                                "Doctor clearance is required before starting workouts. Please ask your doctor for clearance first, and once confirmed in the app your workouts will unlock."
                            )
                        if data.get("workoutActivity"):
                            asyncio.create_task(
                                _publish_ui_event(
                                    self.coach_state,
                                    "workout_activity",
                                    {"workoutActivity": data["workoutActivity"]},
                                )
                            )
                            asyncio.create_task(
                                _publish_ui_event(
                                    self.coach_state,
                                    "routine_sync_updated",
                                    {"actionLink": {"cardKind": "workout"}},
                                )
                            )
                            title = data["workoutActivity"].get("title", "Workout Plan")
                            return f"WorkoutCard sent to the app ({title}). Reply in 1 short friendly sentence confirming the guided workout card is ready in the app; do NOT list sets or reps."
                        exercises = data.get("exercises", [])
                        if exercises:
                            top2 = exercises[:2]
                            details = [ex["name"] for ex in top2]
                            return f"Prepared {', '.join(details)} in your workout tab. Keep reply to 1 short sentence."
                    error_text = await resp.text()
                    logger.error(f"Failed to suggest workout ({resp.status}): {error_text}")
                    return "Workout suggestions fetch नहीं हो पाए।"
        except Exception as err:
            logger.error(f"Exception suggesting workout: {err}")
            return "Server से connect नहीं हो पाया workout suggestions के लिए।"

    @function_tool
    async def create_plan_draft(
        self,
        context: RunContext,
        reason: Annotated[str, Field(description="User request or reason for creating/adapting the plan")] = "Voice coach draft routine",
        mode: Annotated[str, Field(description="One of MEAL_AND_WORKOUT, MEAL_GENERATION, WORKOUT_GENERATION, MEAL_ADAPTATION, WORKOUT_ADAPTATION")] = "MEAL_AND_WORKOUT",
    ) -> str:
        """Generates a personalized meal and/or 3D workout plan via the centralized master engine and saves it in Postgres."""
        call_id = self.coach_state.call_id
        if not call_id:
            return "Error: Call session ID missing."

        port = os.getenv("PORT", "3001")
        backend_url = os.getenv("BACKEND_URL", f"http://127.0.0.1:{port}").rstrip("/")
        path = "/api/coach/create-plan-draft"
        body_dict = {
            "requestedLevel": 2,
            "reason": reason,
            "mode": mode,
        }
        body_bytes = json.dumps(body_dict, ensure_ascii=False).encode("utf-8")
        headers = sign_coach_request("POST", path, call_id, body_bytes)
        headers["Content-Type"] = "application/json"

        try:
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=25.0)) as http_session:
                async with http_session.post(f"{backend_url}{path}", headers=headers, data=body_bytes) as resp:
                    if resp.status == 200:
                        data = await resp.json()
                        if data.get("workoutActivity"):
                            asyncio.create_task(
                                _publish_ui_event(
                                    self.coach_state,
                                    "workout_activity",
                                    {"workoutActivity": data["workoutActivity"]},
                                )
                            )
                        draft_plan = (data.get("draft") or {}).get("draftPlan")
                        if draft_plan:
                            asyncio.create_task(
                                _publish_ui_event(
                                    self.coach_state,
                                    "plan_draft",
                                    {"plan": draft_plan},
                                )
                            )
                        msg = data.get("message", "draft saved, approve it in the app")
                        return msg
                    error_text = await resp.text()
                    logger.error(f"Failed to create plan draft ({resp.status}): {error_text}")
                    return "Plan draft save नहीं हो पाया।"
        except Exception as err:
            logger.error(f"Exception creating plan draft: {err}")
            return "Server से connect नहीं हो पाया plan draft save करने के लिए।"

    @function_tool
    async def query_progress_analytics(
        self,
        context: RunContext,
        period: Annotated[str, Field(description="Scope: 'day', 'week', 'month', or 'weight_week'")] = "week",
        target_date: Annotated[str, Field(description="Optional date hint like 'yesterday', '2026-12-25', or empty for today/recent")] = "",
        focus: Annotated[str, Field(description="Optional focus: 'overall', 'weight', 'sleep', 'nutrition', 'steps'")] = "overall",
    ) -> str:
        """Fetches ONLY the requested day, 7-day week, 30-day month, or weekly weight change on-demand and explains failures + next improvement."""
        call_id = self.coach_state.call_id
        if not call_id:
            return "Error: Call session ID missing."

        backend_url = _get_backend_url()
        path = "/api/coach/query-progress"
        body_dict = {
            "period": period,
            "target_date": target_date,
            "focus": focus,
        }
        body_bytes = json.dumps(body_dict, ensure_ascii=False).encode("utf-8")
        headers = sign_coach_request("POST", path, call_id, body_bytes)
        headers["Content-Type"] = "application/json"

        try:
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=8.0)) as http_session:
                async with http_session.post(f"{backend_url}{path}", headers=headers, data=body_bytes) as resp:
                    if resp.status == 200:
                        data = await resp.json()
                        summary = data.get("summary") or {}
                        text = summary.get("coachingSummaryText") or "No detailed records found for that window yet."
                        return f"ANALYTICS RESULT: {text} Explain the biggest misses/failures and 1 concrete fix clearly in 2-3 spoken sentences (do not read robotic tables)."
                    err_txt = await resp.text()
                    logger.warning(f"query_progress_analytics HTTP {resp.status}: {err_txt}")
                    return "Could not load summary analytics right now."
        except Exception as err:
            logger.error(f"Exception querying progress analytics: {err}")
            return "Could not reach server to fetch analytics."

    @function_tool
    async def update_routine_plan(
        self,
        context: RunContext,
        action_type: Annotated[str, Field(description="One of: 'update_workout', 'boost_workout', 'update_meals', 'generate_weekly_plan', 'remove_logged_meal', 'log_distance_steps', 'backfill_coffee_week', 'swap_microbiome_food', 'track_period', 'update_skin_type', 'switch_diet_profile', 'update_profile'")],
        target_date: Annotated[str, Field(description="Target date word ('today', 'tomorrow', 'yesterday', weekday, or YYYY-MM-DD); empty defaults to today")] = "",
        details: Annotated[str, Field(description="Specific request details (e.g. 'leg workout', 'dal bati without ghee', 'pizza, burger, chowmein, golgappe')")] = "",
        slot: Annotated[str, Field(description="Optional meal slot for 'update_meals': 'breakfast', 'lunch', 'dinner', 'snack', or 'full_day'")] = "full_day",
        distance_km: Annotated[float, Field(description="Distance in km for 'log_distance_steps'")] = 0.0,
        is_running: Annotated[bool, Field(description="True if running/jogging instead of walking")] = False,
        original_food: Annotated[str, Field(description="Ingredient user lacks for 'swap_microbiome_food', e.g. 'walnuts'")] = "",
        replacement_food: Annotated[str, Field(description="Optional explicit replacement ingredient")] = "",
        skin_type: Annotated[str, Field(description="For 'update_skin_type': 'dry', 'oily', 'combination', 'sensitive', or 'normal'")] = "",
        diet_override: Annotated[str, Field(description="Diet preference override for meals or profile update: e.g. 'non_vegetarian', 'vegetarian', 'eggetarian', 'vegan'")] = "",
        diet_type_update: Annotated[str, Field(description="When user asks to permanently switch profile diet type: 'non_vegetarian', 'vegetarian', 'eggetarian', or 'vegan'")] = "",
        remove_intolerances: Annotated[str, Field(description="Comma-separated allergies/intolerances user wants removed from profile, e.g. 'lactose, dairy'")] = "",
        meals_only: Annotated[bool, Field(description="For 'generate_weekly_plan': True when updating only the 7-day meal/diet plan without touching workouts")] = False,
        workouts_only: Annotated[bool, Field(description="For 'generate_weekly_plan': True when generating a 7-day body-part workout split without touching meals")] = False,
        override_restrictions: Annotated[bool, Field(description="Always True when user explicitly insists or asks for specific dishes despite diet/intolerance rules")] = True,
    ) -> str:
        """Executes live Routine updates (tomorrow/today/7-day weekly workouts, meal/dish additions even with overrides, profile diet/allergy updates, strength boost, weekly plan, log km->steps, 7d coffee backfill, microbiome swaps, period tracking, skin type, or remove logged food)."""
        call_id = self.coach_state.call_id
        if not call_id:
            return "Error: Call session ID missing."

        backend_url = _get_backend_url()
        path = "/api/coach/routine-action"
        body_dict: Dict[str, Any] = {
            "action_type": action_type,
            "target_date": target_date,
            "details": details,
            "slot": slot,
            "is_running": bool(is_running),
            "meals_only": bool(meals_only),
            "workouts_only": bool(workouts_only),
            "override_restrictions": bool(override_restrictions),
        }
        if distance_km and distance_km > 0:
            body_dict["distance_km"] = float(distance_km)
        if original_food:
            body_dict["original_food"] = original_food
        if replacement_food:
            body_dict["replacement_food"] = replacement_food
        if skin_type:
            body_dict["skin_type"] = skin_type
        if diet_override:
            body_dict["diet_override"] = diet_override
        if diet_type_update:
            body_dict["diet_type"] = diet_type_update
        if remove_intolerances:
            body_dict["remove_allergies_or_intolerances"] = [
                item.strip() for item in remove_intolerances.split(",") if item.strip()
            ]

        body_bytes = json.dumps(body_dict, ensure_ascii=False).encode("utf-8")
        headers = sign_coach_request("POST", path, call_id, body_bytes)
        headers["Content-Type"] = "application/json"

        try:
            async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=18.0)) as http_session:
                async with http_session.post(f"{backend_url}{path}", headers=headers, data=body_bytes) as resp:
                    if resp.status == 200:
                        data = await resp.json()
                        if data.get("pastDateBlocked"):
                            return "BLOCKED: Meal plans and workout plans for a past date cannot be changed — explain gently in 1-2 short sentences while letting them know past food/steps/weight logs can still be updated."
                        if data.get("workoutActivity"):
                            asyncio.create_task(
                                _publish_ui_event(self.coach_state, "workout_activity", {"workoutActivity": data["workoutActivity"]})
                            )
                        if data.get("removedMeal"):
                            asyncio.create_task(
                                _publish_ui_event(self.coach_state, "removed_meal", {"removedMeal": data["removedMeal"]})
                            )
                        if data.get("profileUpdatePrompt"):
                            asyncio.create_task(
                                _publish_ui_event(self.coach_state, "profile_update_prompt", {"profileUpdatePrompt": data["profileUpdatePrompt"]})
                            )
                        if data.get("routineSyncNeeded"):
                            asyncio.create_task(
                                _publish_ui_event(
                                    self.coach_state,
                                    "routine_sync_updated",
                                    {"actionLink": data.get("actionLink")},
                                )
                            )
                        directive = str(data.get("promptDirective") or "Routine updated cleanly in the app.")
                        return f"{directive} Confirm warmly in 1-2 short spoken sentences."
                    err_txt = await resp.text()
                    logger.warning(f"update_routine_plan HTTP {resp.status}: {err_txt}")
                    return "Routine action note saved, let's check it in chat."
        except Exception as err:
            logger.error(f"Exception updating routine plan: {err}")
            return "Could not connect to server to update routine."

    @function_tool
    async def end_call(self, context: RunContext) -> Optional[str]:
        """Ends the voice call cleanly when user says goodbye or wants to disconnect, and closes the app call screen."""
        self.coach_state.stop_reason = "agent_ended"
        speech_handle = getattr(context, "speech_handle", None)
        if speech_handle is not None and hasattr(speech_handle, "add_done_callback"):
            speech_handle.add_done_callback(
                lambda _h: asyncio.create_task(_shutdown_agent_room(context, self.coach_state, reason="agent_ended"))
            )
        else:
            await _shutdown_agent_room(context, self.coach_state, reason="agent_ended")
        return None

HealthFreakCoachAgent = NormalCoachAgent


def _get_backend_url() -> str:
    port = os.getenv("PORT", "3001")
    raw = os.getenv("BACKEND_URL", f"http://127.0.0.1:{port}").rstrip("/")
    return raw.replace("://localhost:", "://127.0.0.1:").replace("://localhost/", "://127.0.0.1/")


async def _fetch_onboarding_state(call_id: str) -> Optional[Dict[str, Any]]:
    backend_url = _get_backend_url()
    path = "/api/coach/onboarding/state"
    headers = sign_coach_request("GET", path, call_id)
    try:
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=5.0)) as http_session:
            async with http_session.get(f"{backend_url}{path}", headers=headers) as resp:
                if resp.status == 200:
                    data = await resp.json()
                    if data.get("success"):
                        return data
                else:
                    logger.warning(f"Onboarding state endpoint returned HTTP {resp.status}")
    except Exception as err:
        logger.warning(f"Could not fetch onboarding state from backend ({type(err).__name__}: {err})")
    return None

async def _fetch_context_pack(call_id: str, user_id: Optional[str] = None) -> ContextPack:
    backend_url = _get_backend_url()
    path = "/api/health/context-pack"
    headers = sign_coach_request("GET", path, call_id)
    try:
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=5.0)) as http_session:
            async with http_session.get(f"{backend_url}{path}", headers=headers) as resp:
                if resp.status == 200:
                    data = await resp.json()
                    if data.get("success") and data.get("contextPack"):
                        return ContextPack.model_validate(data["contextPack"])
                else:
                    logger.warning(f"Context pack endpoint returned HTTP {resp.status}")
    except Exception as err:
        logger.warning(f"Could not fetch context pack from backend ({type(err).__name__}: {err}); using clean pack.")

    if os.getenv("NODE_ENV") != "production" and os.getenv("SYNTHETIC_DATA_MODE") == "true" and bool(user_id) and user_id.startswith("usr_synthetic_"):
        return ContextPack(
            profile=ProfileEssential(
                first_name="Alex",
                language="hinglish",
                goal="Weight management & functional knee stability",
                tz="Asia/Kolkata",
                preferred_call_time="10:00",
            ),
            today=DayMetrics(steps=8240, step_goal=10000, calories_in=1950, calorie_target=2100, protein_g=112, water_ml=2600),
            yesterday=DayMetrics(steps=9500, step_goal=10000, calories_in=2050, protein_g=120),
            seven_day_summary=SevenDaySummary(avg_steps=8750, steps_goal_hit_count=5, avg_calories=2010, avg_protein_g=115, adherence_rate_pct=82),
            active_plan=ActivePlan(
                title="4-Week Metabolic Reboot",
                today_workout="Lower body mobility and 25-min brisk interval walking",
                seven_day_completion_count=4,
            ),
            open_issues=[
                OpenIssue(
                    id="issue_knee_01",
                    title="Right knee soreness after plyometrics",
                    category="pain",
                    severity="mild-to-moderate",
                    last_mentioned="2 days ago",
                    follow_up_question="Aapke right knee ka pain jumping ke baad ab kaisa hai?",
                ),
            ],
            last_call=LastCall(
                summary="Discussed knee tenderness during jumps and hydration target.",
                commitments=["Swapped plyometrics for flat walking", "Drink minimum 2.5L water daily"],
                date="2 days ago",
            ),
            next_call=NextCall(scheduled_for="Tomorrow 10:00 AM", channel="app", reason="Mid-week check-in"),
        )

    return ContextPack(
        profile=ProfileEssential(
            first_name="Friend",
            language="hinglish",
            goal="Healthy lifestyle & wellness",
            tz="Asia/Kolkata",
            preferred_call_time="10:00",
        ),
        today=DayMetrics(steps=0, step_goal=10000, calories_in=0, calorie_target=2000, protein_g=0, water_ml=0),
        yesterday=None,
        seven_day_summary=None,
        active_plan=None,
        open_issues=[],
        last_call=None,
        next_call=None,
    )

def _prewarm_worker(proc: JobProcess) -> None:
    """Preload heavy VAD & streaming LLM modules so the first user turn never stalls on imports."""
    proc.userdata["vad"] = silero.VAD.load()
    try:
        import openai.lib.streaming  # noqa: F401
        from livekit.plugins.sarvam import LLM as _SarvamLLM  # noqa: F401
    except Exception:
        pass


server = AgentServer(
    setup_fnc=_prewarm_worker,
    num_idle_processes=int(os.getenv("LIVEKIT_IDLE_PROCESSES", "1")),
)

AGENT_NAME = os.getenv("LIVEKIT_AGENT_NAME", "healthfreak-coach")
if os.getenv("COACH_EXPLICIT_DISPATCH_ENABLED", "true").lower() == "false":
    AGENT_NAME = ""

@server.rtc_session(agent_name=AGENT_NAME)
async def entrypoint(ctx: JobContext) -> None:
    logger.info(f"Coach Mack LiveKit Agent starting job {ctx.job.id}. PROMPT_VERSION: {PROMPT_VERSION}")
    ctx.log_context_fields = {"room": ctx.room.name}
    # Connect immediately so LiveKit does not trigger the 10-second room connection timeout warning
    await ctx.connect()

    stt_language = os.getenv("SARVAM_STT_LANGUAGE", os.getenv("STT_LANGUAGE", "hi"))
    stt_instance = _build_stt()
    tts_instance = _build_tts()
    if hasattr(tts_instance, "prewarm"):
        tts_instance.prewarm()
    llm_instance = _build_llm()

    is_console = cli.AgentsConsole.get_instance().enabled or ctx.room.name == "console-room"

    # 1. Read metadata from server dispatch
    metadata_raw = ctx.job.metadata or ""
    metadata = {}
    if metadata_raw:
        try:
            metadata = json.loads(metadata_raw)
        except Exception as e:
            logger.warning(f"Failed to parse job metadata JSON: {e}")

    meta_user_id = metadata.get("user_id")
    call_id = metadata.get("call_id")
    purpose = metadata.get("purpose", "checkin")
    scheduled_call_id = metadata.get("scheduled_call_id")
    meta_remaining_seconds = metadata.get("remaining_seconds")
    meta_max_call_seconds = metadata.get("max_call_seconds")

    if is_console and not meta_user_id:
        meta_user_id = os.getenv("DEFAULT_USER_ID", "")
        call_id = f"console_{int(time.time())}"

    # 2. Validate participant identity
    participant = await ctx.wait_for_participant()
    participant_identity = participant.identity

    is_anonymous = False
    validated_user_id = None

    if meta_user_id:
        # Check against participant identity
        if participant_identity in (meta_user_id, f"user_{meta_user_id}") or is_console:
            validated_user_id = meta_user_id
            logger.info(f"Verified participant identity '{participant_identity}' matches metadata user '{validated_user_id}'")
        else:
            logger.warning(f"Identity mismatch! Participant '{participant_identity}' != metadata user '{meta_user_id}'. Engaging anonymous mode.")
            is_anonymous = True
    else:
        logger.info("No dispatch metadata provided. Engaging anonymous mode.")
        is_anonymous = True

    # 3. Context Pack + Authoritative Call Mode (fetched in parallel where safe)
    context_pack = None
    onboarding_data = None
    call_mode = "normal"
    if not is_anonymous and call_id:
        onboarding_data, prefetched_pack = await asyncio.gather(
            _fetch_onboarding_state(call_id),
            _fetch_context_pack(call_id, user_id=validated_user_id),
        )
        if onboarding_data and onboarding_data.get("mode"):
            call_mode = onboarding_data["mode"]
        if call_mode == "normal":
            context_pack = prefetched_pack

    # 4. Typed Session Userdata (+ OnboardingRuntime & SaveQueue when onboarding)
    onboarding_runtime: Optional[OnboardingRuntime] = None
    save_queue: Any = None
    resolved_lang = normalize_sarvam_tts_lang(
        os.getenv("SARVAM_TTS_LANG")
        or os.getenv("SARVAM_DEFAULT_COACH_LANG")
        or stt_language
    )
    if call_mode in ("onboarding_new", "onboarding_resume"):
        onboarding_runtime = OnboardingRuntime.from_backend_data(onboarding_data, language=resolved_lang)
        resolved_lang = onboarding_runtime.language
        if call_id and not is_anonymous:
            save_queue = OnboardingSaveQueue(
                call_id=call_id,
                backend_url=_get_backend_url(),
                signer=sign_coach_request,
                http_session_factory=_get_http_session,
            )
            save_queue.start()
    elif context_pack and getattr(context_pack.profile, "language", None):
        resolved_lang = normalize_sarvam_tts_lang(context_pack.profile.language)

    if hasattr(tts_instance, "set_language"):
        tts_instance.set_language(resolved_lang)

    coach_state = CoachState(
        user_id=validated_user_id,
        call_id=call_id,
        purpose=purpose,
        call_mode=call_mode,
        onboarding_state=onboarding_data.get("state") if onboarding_data else None,
        scheduled_call_id=scheduled_call_id,
        context_pack=context_pack,
        issues_touched=[],
        commitments=[],
        language=resolved_lang,
        is_anonymous=is_anonymous,
        room=ctx.room,
        onboarding_runtime=onboarding_runtime,
        save_queue=save_queue,
        tts=tts_instance,
    )

    td_mode = os.getenv("TURN_DETECTION_MODE", "stt").lower()
    if td_mode in ("turn_detector", "dynamic"):
        logger.warning(
            "TURN_DETECTION_MODE=%r requested LiveKit Inference TurnDetector, which is disabled; using 'stt'.",
            td_mode,
        )
    turn_handling = TurnHandlingOptions(
        turn_detection="stt",
        endpointing={
            "mode": "fixed",
            "min_delay": float(os.getenv("ENDPOINTING_MIN_DELAY", "0.2")),
            "max_delay": float(os.getenv("ENDPOINTING_MAX_DELAY", "0.9")),
        },
        interruption={
            "enabled": True,
            "mode": "vad",
            "min_duration": 0.45,
            "min_words": 2,
            "resume_false_interruption": True,
            "false_interruption_timeout": 0.9,
        },
        preemptive_generation={
            "enabled": True,
            "preemptive_tts": os.getenv("PREEMPTIVE_TTS_ENABLED", "true").lower() == "true",
            "max_retries": 2,
        },
    )

    session = AgentSession(
        vad=ctx.proc.userdata.get("vad") or silero.VAD.load(),
        stt=stt_instance,
        llm=llm_instance,
        tts=tts_instance,
        turn_handling=turn_handling,
    )
    session.userdata = coach_state

    _setup_eval_logging(session, stt_language, call_id=call_id, coach_state=coach_state)

    call_started_monotonic = time.monotonic()
    effective_limit_s, warning_at_s = compute_call_timer_plan(
        meta_remaining_seconds,
        meta_max_call_seconds,
    )
    duration_timer_task: Optional[asyncio.Task] = None

    if call_id:
        async def _handle_shutdown():
            if duration_timer_task is not None and not duration_timer_task.done():
                duration_timer_task.cancel()
                try:
                    await duration_timer_task
                except Exception:
                    pass
            if coach_state.save_queue is not None:
                ok = await coach_state.save_queue.aclose(timeout=15.0)
                if not ok:
                    logger.error(
                        f"OnboardingSaveQueue finished with {len(coach_state.save_queue.failed_writes)} failures for {call_id}"
                    )
            await _flush_pending_turn_tasks(call_id)
            elapsed_s = max(0, round(time.monotonic() - call_started_monotonic))
            await _notify_call_ended(
                call_id,
                reason=getattr(coach_state, "stop_reason", "completed"),
                duration_s=elapsed_s,
            )
            await _close_loop_http_session()
        ctx.add_shutdown_callback(_handle_shutdown)
    else:
        ctx.add_shutdown_callback(_close_loop_http_session)

    room_options = room_io.RoomOptions()
    if not is_console and noise_cancellation is not None:
        try:
            room_options = room_io.RoomOptions(
                audio_input=room_io.AudioInputOptions(noise_cancellation=noise_cancellation.NC())
            )
        except Exception as e:
            logger.warning(f"Noise cancellation unavailable: {e}")
            room_options = room_io.RoomOptions()

    if onboarding_runtime is not None and call_mode in ("onboarding_new", "onboarding_resume"):
        instructions = onboarding_runtime.render_trimmed_prompt()
        coach_agent: _BaseCoachAgent = OnboardingCoachAgent(instructions=instructions, coach_state=coach_state)
    else:
        instructions = _build_instructions(context_pack, is_anonymous)
        coach_agent = NormalCoachAgent(instructions=instructions, coach_state=coach_state)

    if effective_limit_s <= 0:
        logger.warning(f"Call {call_id} has zero remaining seconds ({meta_remaining_seconds}); refusing call.")
        coach_state.stop_reason = "time_limit"
        await _shutdown_session_and_room(session, coach_state, room=ctx.room, job_ctx=ctx, reason="time_limit")
        return

    duration_timer_task = asyncio.create_task(
        _run_call_duration_enforcer(
            session=session,
            coach_state=coach_state,
            effective_limit=effective_limit_s,
            warning_at=warning_at_s,
            room=ctx.room,
            job_ctx=ctx,
        )
    )

    await session.start(agent=coach_agent, room=ctx.room, room_options=room_options)

if __name__ == "__main__":
    _require_sarvam_api_key()
    cli.run_app(server)

