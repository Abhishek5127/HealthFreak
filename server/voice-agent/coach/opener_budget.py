import os
import re
import json
from pathlib import Path
from typing import Optional, NamedTuple, AsyncIterable, AsyncGenerator

import subprocess
from datetime import datetime

def _get_git_commit_sha() -> str:
    for env_var in ("RENDER_GIT_COMMIT", "EAS_BUILD_GIT_COMMIT_HASH", "GIT_COMMIT"):
        val = os.getenv(env_var)
        if val:
            return val[:7]
    try:
        out = subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], stderr=subprocess.DEVNULL, timeout=2)
        sha = out.decode("utf-8").strip()
        if sha:
            return sha
    except Exception:
        pass
    return "unknown"

def _get_prompt_version() -> str:
    date_str = datetime.utcnow().strftime("%Y-%m-%d")
    return f"{date_str}.coach-context-v2.{_get_git_commit_sha()}"

PROMPT_VERSION = _get_prompt_version()

class OpenerMatchResult(NamedTuple):
    has_opener: bool
    matched_clause: str
    remaining_text: str

_PATTERNS_CACHE = None

def _load_patterns():
    global _PATTERNS_CACHE
    if _PATTERNS_CACHE is not None:
        return _PATTERNS_CACHE

    # Search known paths for opener_patterns.json
    candidates = [
        Path(__file__).resolve().parent / "opener_patterns.json",
        Path(__file__).resolve().parent.parent.parent / "src" / "coach" / "style" / "opener_patterns.json",
    ]
    for p in candidates:
        if p.exists():
            try:
                with open(p, "r", encoding="utf-8") as f:
                    _PATTERNS_CACHE = json.load(f)
                    return _PATTERNS_CACHE
            except Exception:
                pass

    _PATTERNS_CACHE = {
        "interjections_roman": ["arre", "are", "arey", "arrey", "oye", "hey", "oh", "wah", "namaste", "hello", "hi"],
        "interjections_devanagari": ["अरे", "ओह", "वाह", "अरे वाह", "ओए", "नमस्ते", "हैलो", "हाय"],
        "honorifics": ["ji", "जी"],
        "min_gap_sentences_default": 20,
    }
    return _PATTERNS_CACHE

def count_sentences(text: str) -> int:
    """Counts sentences while ignoring decimals (2.5) and common abbreviations (Dr., kg., etc.)."""
    if not text or not text.strip():
        return 0

    sanitized = text.strip()
    # Mask decimals
    sanitized = re.sub(r'(\d+)\.(\d+)', r'\1_\2', sanitized)
    # Mask common abbreviations
    sanitized = re.sub(r'\b(dr|mr|mrs|ms|vs|approx|e\.g|i\.e|etc|kg|km|ml|min|sec)\.', r'\1_', sanitized, flags=re.IGNORECASE)

    matches = re.findall(r'([.?!।]+)', sanitized)
    if not matches:
        return 1 if len(sanitized) > 0 else 0
    return max(1, len(matches))

def detect_leading_opener(text: str, user_name: Optional[str] = None) -> OpenerMatchResult:
    """Checks if text starts with an interjection or user name (Roman / Devanagari).
    Only matches leading clause at the beginning of the text. Mid-sentence uses are untouched.
    """
    if not text or not text.strip():
        return OpenerMatchResult(False, "", text)

    patterns = _load_patterns()
    trimmed = text.strip()

    interjections = sorted(
        patterns.get("interjections_devanagari", []) +
        patterns.get("interjections_roman", []),
        key=len,
        reverse=True
    )
    honorific_regex = r'(?:\s+(?:ji|जी))?'

    clean_name = user_name.strip() if user_name else None
    name_parts = []
    if clean_name and clean_name.lower() != "friend":
        name_parts.append(re.escape(clean_name))

    # 1. Composite: [Interjection] [Name] [Honorific]? [,!:-]?
    for inter in interjections:
        esc_inter = re.escape(inter)
        if name_parts:
            for np in name_parts:
                comp_pattern = re.compile(rf'^({esc_inter}\s+{np}{honorific_regex}\s*[,!:-]?\s*)', re.IGNORECASE)
                m = comp_pattern.match(trimmed)
                if m:
                    clause = m.group(1)
                    rem = trimmed[len(clause):].strip()
                    if rem:
                        rem = rem[0].upper() + rem[1:]
                    return OpenerMatchResult(True, clause, rem)

        # Generic composite: [Interjection] [Single Word / Name] [Honorific]? [,!:-]
        generic_pattern = re.compile(rf'^({esc_inter}\s+\S+{honorific_regex}\s*[,!:-]\s*)', re.IGNORECASE)
        m_gen = generic_pattern.match(trimmed)
        if m_gen:
            clause = m_gen.group(1)
            rem = trimmed[len(clause):].strip()
            if rem:
                rem = rem[0].upper() + rem[1:]
            return OpenerMatchResult(True, clause, rem)

        # 2. Standalone Interjection: [Interjection] [,!:-]?
        inter_pattern = re.compile(rf'^({esc_inter}\s*[,!:-]?\s*)', re.IGNORECASE)
        m_inter = inter_pattern.match(trimmed)
        if m_inter:
            clause = m_inter.group(1)
            rem = trimmed[len(clause):].strip()
            if rem:
                rem = rem[0].upper() + rem[1:]
            return OpenerMatchResult(True, clause, rem)

    # 3. Standalone Name: [Name] [Honorific]? [,!:-]?
    if name_parts:
        for np in name_parts:
            name_pattern = re.compile(rf'^({np}{honorific_regex}\s*[,!:-]?\s*)', re.IGNORECASE)
            m_name = name_pattern.match(trimmed)
            if m_name:
                clause = m_name.group(1)
                rem = trimmed[len(clause):].strip()
                if rem:
                    rem = rem[0].upper() + rem[1:]
                return OpenerMatchResult(True, clause, rem)

    return OpenerMatchResult(False, "", text)

class SessionOpenerState:
    def __init__(self, min_gap: int):
        self.sentences_since_last_opener = min_gap  # Allows turn 0 opener
        self.last_opener_used: Optional[str] = None
        self.turn_index = 0
        self.self_intro_used = False


_SELF_INTRO_PATTERNS = [
    r"(?:मैं|main)\s+(?:coach\s+mack|कोच\s+मैक)\s+(?:हूँ|हुँ|हूं|hoon|hu|bol\s+raha\s+hoon|बोल\s+रहा\s+हूँ|बोल\s+रही\s+हूँ)",
    r"मेरा\s+नाम\s+(?:coach\s+mack|कोच\s+मैक)\s+है",
    r"(?:i\s+am|i'm|this\s+is|my\s+name\s+is)\s+coach\s+mack",
    r"coach\s+mack\s+(?:here|speaking|this\s+side)",
]
_SELF_INTRO_LEADING_RE = re.compile(
    rf"^(?:{'|'.join(_SELF_INTRO_PATTERNS)})\s*[.?!।,:-]*\s*",
    re.IGNORECASE,
)
_SELF_INTRO_PREFIXES = (
    "मैं",
    "मेरा",
    "main",
    "i am",
    "i'm",
    "this is",
    "my name is",
    "coach mack",
)


def detect_self_introduction(text: str) -> OpenerMatchResult:
    """Detects repetitive Coach Mack self-introductions at the start of a reply."""
    if not text or not text.strip():
        return OpenerMatchResult(False, "", text)
    trimmed = text.strip()
    m = _SELF_INTRO_LEADING_RE.match(trimmed)
    if not m:
        return OpenerMatchResult(False, "", text)
    clause = m.group(0)
    rem = trimmed[len(clause):].strip()
    if rem:
        rem = rem[0].upper() + rem[1:]
    return OpenerMatchResult(True, clause, rem)

_SELF_INTRO_INLINE_RE = re.compile(
    rf"(?:^|(?<=[.?!।\s]))(?:{'|'.join(_SELF_INTRO_PATTERNS)})\s*[.?!।,:-]*\s*",
    re.IGNORECASE,
)


def strip_midcall_self_intro(text: str) -> tuple[str, bool]:
    """Removes 'मैं Coach Mack हूँ' / 'I am Coach Mack' anywhere in a reply cleanly."""
    if not text or not text.strip():
        return text, False
    cleaned, n = _SELF_INTRO_INLINE_RE.subn(" ", text)
    if n == 0:
        return text, False
    cleaned = re.sub(r"\s{2,}", " ", cleaned).strip()
    cleaned = re.sub(r"^[.?!।,:-]+\s*", "", cleaned).strip()
    if cleaned:
        cleaned = cleaned[0].upper() + cleaned[1:]
    return cleaned, True


def _is_self_intro_prefix(trimmed_lower: str) -> bool:
    for pref in _SELF_INTRO_PREFIXES:
        if pref.startswith(trimmed_lower) or trimmed_lower.startswith(pref):
            return True
    return False


class OpenerBudget:
    _sessions: dict[str, SessionOpenerState] = {}
    _telemetry_events: list[dict] = []

    @classmethod
    def get_min_gap(cls) -> int:
        env_val = os.getenv("OPENER_MIN_GAP_SENTENCES")
        if env_val:
            try:
                parsed = int(env_val)
                if parsed > 0:
                    return parsed
            except ValueError:
                pass
        return _load_patterns().get("min_gap_sentences_default", 20)

    @classmethod
    def get_state(cls, session_id: str) -> SessionOpenerState:
        if session_id not in cls._sessions:
            cls._sessions[session_id] = SessionOpenerState(cls.get_min_gap())
        return cls._sessions[session_id]

    @classmethod
    def is_opener_allowed(cls, session_id: str) -> bool:
        state = cls.get_state(session_id)
        return state.turn_index == 0 or state.sentences_since_last_opener >= cls.get_min_gap()

    @classmethod
    def process_reply(
        cls,
        session_id: str,
        text: str,
        user_name: Optional[str] = None,
        path: str = "voice_agent",
        lang: str = "hi"
    ) -> tuple[str, str, int]:
        """Processes a reply, enforcing the opener budget & stripping repeated self-intros.
        Returns: (cleaned_text, action, sentence_count) where action in ('allowed', 'stripped', 'none').
        """
        state = cls.get_state(session_id)
        min_gap = cls.get_min_gap()

        result_text = text
        stripped_intro = False
        if state.turn_index >= 1 or state.self_intro_used:
            result_text, stripped_intro = strip_midcall_self_intro(result_text)
        else:
            intro_det = detect_self_introduction(result_text)
            if intro_det.has_opener:
                state.self_intro_used = True

        detection = detect_leading_opener(result_text, user_name)
        sent_count = count_sentences(detection.remaining_text if detection.has_opener else result_text)

        action = "stripped" if stripped_intro else "none"

        if detection.has_opener:
            if state.turn_index == 0 or state.sentences_since_last_opener >= min_gap:
                action = "allowed" if not stripped_intro else "stripped"
                state.sentences_since_last_opener = 0
                state.last_opener_used = detection.matched_clause.strip()
            else:
                action = "stripped"
                result_text = detection.remaining_text
                if state.turn_index >= 1 or state.self_intro_used:
                    result_text, _ = strip_midcall_self_intro(result_text)

            cls.record_telemetry({
                "path": path,
                "lang": lang,
                "action": action,
                "gap": state.sentences_since_last_opener,
            })

        state.sentences_since_last_opener += sent_count
        state.turn_index += 1

        return result_text, action, sent_count

    @classmethod
    def record_telemetry(cls, event: dict) -> None:
        cls._telemetry_events.append(event)
        if len(cls._telemetry_events) > 500:
            cls._telemetry_events.pop(0)

    @classmethod
    def get_telemetry(cls) -> list[dict]:
        return list(cls._telemetry_events)

    @classmethod
    def reset_session(cls, session_id: str) -> None:
        cls._sessions.pop(session_id, None)

    @classmethod
    def can_use_opener(cls, session_id: str) -> bool:
        state = cls.get_state(session_id)
        return state.turn_index == 0 or state.sentences_since_last_opener >= cls.get_min_gap()

    @classmethod
    def sanitize_history(cls, messages: list[dict], user_name: Optional[str] = None) -> list[dict]:
        """Strips leading opener clauses and repeated self-intros from earlier assistant turns."""
        sanitized = []
        for idx, m in enumerate(messages):
            if m.get("role") in ("assistant", "coach"):
                content = m.get("content") or m.get("text") or ""
                updated = content
                if idx > 0:
                    updated, _ = strip_midcall_self_intro(updated)
                det = detect_leading_opener(updated, user_name)
                if det.has_opener:
                    updated = det.remaining_text
                if updated != content:
                    new_m = dict(m)
                    if "content" in new_m:
                        new_m["content"] = updated
                    if "text" in new_m:
                        new_m["text"] = updated
                    sanitized.append(new_m)
                    continue
            sanitized.append(m)
        return sanitized

async def filter_streaming_opener(
    text_stream: AsyncIterable[str],
    user_name: Optional[str],
    session_id: str,
    path: str = "voice_agent",
    lang: str = "hi"
) -> AsyncGenerator[str, None]:
    """Buffers initial tokens only while the text so far is a prefix of a detection pattern or self-intro.
    Streams normal replies immediately while stripping repeated openers & mid-call self-introductions.
    """
    state = OpenerBudget.get_state(session_id)
    can_bypass_opener = OpenerBudget.can_use_opener(session_id) and state.turn_index == 0 and not state.self_intro_used
    if can_bypass_opener:
        # Turn 0 only: check quickly if model used self-intro, mark it, yield without blocking
        first_chunk_seen = False
        prefix_buf = ""
        async for chunk in text_stream:
            if not first_chunk_seen:
                prefix_buf += chunk
                if len(prefix_buf) >= 24 or any(p in prefix_buf for p in (".", "।", "!", "?")):
                    first_chunk_seen = True
                    if detect_self_introduction(prefix_buf).has_opener:
                        state.self_intro_used = True
                    yield prefix_buf
            else:
                yield chunk
        if not first_chunk_seen and prefix_buf:
            if detect_self_introduction(prefix_buf).has_opener:
                state.self_intro_used = True
            yield prefix_buf
        state.turn_index += 1
        return

    patterns_data = _load_patterns()
    all_patterns = patterns_data.get("interjections_devanagari", []) + patterns_data.get("interjections_roman", [])
    name = (user_name or "").strip().lower()
    candidate_patterns = []
    for p in all_patterns:
        candidate_patterns.append(p.lower())
        if name and name != "friend":
            candidate_patterns.append(f"{p.lower()} {name}")
    if name and name != "friend":
        candidate_patterns.append(name)

    buffer = ""
    prefix_decided = False

    async for chunk in text_stream:
        if prefix_decided:
            # Also strip mid-sentence self-intros if streamed after sentence boundaries
            if "coach mack" in chunk.lower() or "कोच मैक" in chunk:
                cleaned_chunk, _ = strip_midcall_self_intro(chunk)
                if cleaned_chunk:
                    yield cleaned_chunk
            else:
                yield chunk
            continue

        buffer += chunk
        trimmed = buffer.lstrip().lower()
        if not trimmed:
            continue

        is_opener_pref = any(p.startswith(trimmed) for p in candidate_patterns)
        is_intro_pref = _is_self_intro_prefix(trimmed) and len(trimmed) < 35 and not any(
            sep in trimmed for sep in (".", "।", "?", "!")
        )

        if is_opener_pref or is_intro_pref:
            det_intro = detect_self_introduction(buffer)
            if det_intro.has_opener:
                cleaned, _, _ = OpenerBudget.process_reply(
                    session_id=session_id,
                    text=buffer,
                    user_name=user_name,
                    path=path,
                    lang=lang,
                )
                if cleaned:
                    yield cleaned
                buffer = ""
                prefix_decided = True
                continue
            det = detect_leading_opener(buffer, user_name)
            if det.has_opener and not _is_self_intro_prefix(det.remaining_text.lstrip().lower()[:20]):
                cleaned, _, _ = OpenerBudget.process_reply(
                    session_id=session_id,
                    text=buffer,
                    user_name=user_name,
                    path=path,
                    lang=lang,
                )
                if cleaned:
                    yield cleaned
                buffer = ""
                prefix_decided = True
            continue

        # Not a prefix of any pattern: flush immediately
        prefix_decided = True
        det = detect_leading_opener(buffer, user_name)
        det_intro = detect_self_introduction(buffer)
        if det.has_opener or det_intro.has_opener:
            cleaned, _, _ = OpenerBudget.process_reply(
                session_id=session_id,
                text=buffer,
                user_name=user_name,
                path=path,
                lang=lang,
            )
            if cleaned:
                yield cleaned
        else:
            state.turn_index += 1
            yield buffer
        buffer = ""

    if not prefix_decided and buffer:
        cleaned, _, _ = OpenerBudget.process_reply(
            session_id=session_id,
            text=buffer,
            user_name=user_name,
            path=path,
            lang=lang,
        )
        if cleaned:
            yield cleaned
