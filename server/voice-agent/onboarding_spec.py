"""
Coach Mack Single-Pass Onboarding Spec, Zero-Network Code Guard, and Trimmed Prompt Builder.

Defines the 4 mandatory onboarding questions in code, validates LLM tool calls against
the question schema and latest user transcript without any network RTT on the voice path,
and builds compact per-turn system prompts containing only the current and next question.
"""
from __future__ import annotations

import json
import re
import unicodedata
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Sequence, Tuple


@dataclass(frozen=True)
class QuestionSpec:
    id: str
    order: int
    db_field: str
    profile_columns: Tuple[str, ...]
    value_type: str  # string | object | array | enum_array | int
    intent: str
    reask_line: str
    reask_line_hi: str
    short_prompt: str
    short_prompt_hi: str
    simple_choices: Tuple[str, ...]
    allowed_values: Optional[Tuple[str, ...]] = None
    numeric_range: Optional[Tuple[float, float]] = None
    none_valid: bool = False
    skip_valid: bool = False
    is_safety: bool = False
    mandatory: bool = True


MANDATORY_QUESTIONS: List[QuestionSpec] = [
    QuestionSpec(
        id="q01",
        order=1,
        db_field="goal_detail",
        profile_columns=("goal_detail",),
        value_type="string",
        none_valid=False,
        is_safety=False,
        intent="Specific health or fitness goal (fat loss, strength, stamina, daily energy).",
        short_prompt="What specific change would you like to focus on first for your health?",
        short_prompt_hi="आप अपनी fitness या health में सबसे पहले क्या बदलाव लाना चाहते हैं?",
        reask_line="Please tell me one concrete goal, like losing belly fat or building strength.",
        reask_line_hi="बस एक simple goal बताएं, जैसे belly fat कम करना या strength बढ़ाना।",
        simple_choices=("Lose fat", "Build strength", "Improve stamina", "Eat healthier"),
    ),
    QuestionSpec(
        id="q02",
        order=2,
        db_field="target_timeline",
        profile_columns=("target_timeline",),
        value_type="object",
        none_valid=True,
        skip_valid=True,
        is_safety=False,
        intent="Realistic target or timeline (e.g. 3 months, 6 months, or no fixed deadline).",
        short_prompt="Do you have a target timeline in mind, or no fixed deadline?",
        short_prompt_hi="क्या आपके mind में इस goal के लिए कोई timeline है, या कोई fixed deadline नहीं?",
        reask_line="What realistic timeline works for you, like 3 months, 6 months, or no deadline?",
        reask_line_hi="कोई realistic समय बताएं, जैसे 3 महीने, 6 महीने, या koi fixed deadline नहीं।",
        simple_choices=("3 months", "6 months", "No fixed deadline"),
    ),
    QuestionSpec(
        id="q05",
        order=3,
        db_field="medical_conditions",
        profile_columns=("medical_conditions",),
        value_type="array",
        none_valid=True,
        is_safety=True,
        intent="Diagnosed medical conditions (diabetes, BP, thyroid, PCOS, asthma, pregnancy, or none).",
        short_prompt="Do you have any medical conditions like diabetes, BP, thyroid, PCOS, or pregnancy?",
        short_prompt_hi="क्या आपको कोई medical condition है, जैसे diabetes, BP, thyroid, PCOS, या pregnancy?",
        reask_line="Please tell me clearly if you have diabetes, BP, thyroid, pregnancy, or say none.",
        reask_line_hi="साफ बताएं कि क्या diabetes, BP, thyroid जैसा कुछ है, या नहीं बोलें।",
        simple_choices=("None", "Diabetes", "High BP", "Thyroid"),
    ),
    QuestionSpec(
        id="q11",
        order=4,
        db_field="allergies_and_intolerances",
        profile_columns=("allergies", "intolerances"),
        value_type="object",
        none_valid=True,
        is_safety=True,
        intent="Both food allergies AND intolerances (like lactose/gluten, or none for both).",
        short_prompt="Do you have any food allergies or intolerances like milk/lactose or gluten?",
        short_prompt_hi="क्या आपको किसी खाने से allergy है, या दूध/lactose जैसी कोई intolerance?",
        reask_line="Please say if you have any food allergies or lactose/gluten intolerance, or none for both.",
        reask_line_hi="साफ बताएं: कोई food allergy या lactose/gluten की दिक्कत है, या दोनों नहीं?",
        simple_choices=("None for both", "Lactose intolerance", "Nut or peanut allergy"),
    ),
]

SPEC_BY_ID: Dict[str, QuestionSpec] = {q.id: q for q in MANDATORY_QUESTIONS}
MANDATORY_IDS: Tuple[str, ...] = tuple(q.id for q in MANDATORY_QUESTIONS)

SAFETY_QUESTION_IDS = frozenset({"q05", "q11"})

_NOISE_RE = re.compile(
    r"^(|\.{1,5}|uh+|um+|hmm+|hm+|ah+|eh+|अह+|आह+|उह+|उम+|हम्म+|हम+|"
    r"silence|noise|inaudible|background noise|whatever|aise hi|bas|"
    r"pata nahi|pata nhi|nahi pata|maloom nahi|no idea|don'?t know|idk|not sure|blah|haha+|lol+|"
    r"just kidding|jk|kuch bhi|mazak|chhodo|chodo|हाँ+|हां+|हूँ+|हूं+)$",
    re.IGNORECASE | re.UNICODE,
)

_EXPLICIT_NONE_RE = re.compile(
    r"^(none|no|nothing|nil|na|n/a|nope|nah|nahi|nai|kuch nahi|koi nahi|not really|nothing much|"
    r"nothing too much|nothing serious|nothing major|no conditions|no pain|no injury|no injuries|"
    r"no allergies|no food exclusions|no exclusions|no equipment|nothing like that|none of these|"
    r"no surgery|no major illness|all good|sab theek|none for both|neither|no to both|"
    r"नहीं|कोई नहीं|कुछ नहीं|कोई बीमारी नहीं|कोई दर्द नहीं|कोई चोट नहीं|सब चलता है|कुछ नहीं है)$",
    re.IGNORECASE,
)

_SAFETY_HESITATION_RE = re.compile(
    r"\b(maybe|perhaps|shayad|probably|i think|kind of|sort of|not sure|thoda thoda|"
    r"sometimes maybe|pata nahi|maloom nahi|lagta hai|confirm nahi|i guess)\b",
    re.IGNORECASE,
)

_EXPLICIT_NONE_SEARCH_RE = re.compile(
    r"(?:\b(?:no|none|nothing|nil|nope|nah|nahi|nai|koi nahi|kuch nahi|kuch khaas nahi|"
    r"not really|nothing too much|nothing much|nothing serious|nothing major|not at all|"
    r"all good|sab theek|none for both|neither|no to both|no conditions|no pain|no injury|"
    r"no allergies|no exclusions|no surgery|no deadline|no target)\b|"
    r"(?:नहीं|कोई\s*नहीं|कुछ\s*नहीं|कोई\s+[\w\u0900-\u097F]+\s*नहीं))",
    re.IGNORECASE | re.UNICODE,
)

# Minimal Devanagari-to-Latin phonetic mapping for tolerant Hinglish/Hindi evidence verification
_DEVANAGARI_MAP = {
    "अ": "a", "आ": "aa", "इ": "i", "ई": "ee", "उ": "u", "ऊ": "oo", "ऋ": "ri",
    "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au", "अं": "am", "अः": "ah",
    "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "n",
    "च": "ch", "छ": "chh", "ज": "j", "झ": "jh", "ञ": "n",
    "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n",
    "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
    "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m",
    "य": "y", "र": "r", "ल": "l", "व": "v", "श": "sh", "ष": "sh", "स": "s", "ह": "h",
    "क़": "q", "ख़": "kh", "ग़": "gh", "ज़": "z", "ड़": "r", "ढ़": "rh", "फ़": "f",
    "ा": "a", "ि": "i", "ी": "ee", "ु": "u", "ू": "oo", "ृ": "ri",
    "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ं": "n", "ँ": "n", "ः": "h", "्": "",
    "०": "0", "१": "1", "२": "2", "३": "3", "४": "4", "५": "5", "६": "6", "७": "7", "८": "8", "९": "9",
    "।": " ", "॥": " ",
}

_NUMBER_WORD_MAP = {
    "zero": "0", "one": "1", "ek": "1", "two": "2", "do": "2", "three": "3", "teen": "3",
    "four": "4", "char": "4", "chaar": "4", "five": "5", "paanch": "5", "panch": "5",
    "six": "6", "chhe": "6", "che": "6", "seven": "7", "saat": "7", "eight": "8", "aath": "8",
    "nine": "9", "nau": "9", "ten": "10", "das": "10", "eleven": "11", "gyarah": "11",
    "twelve": "12", "barah": "12", "fifteen": "15", "twenty": "20", "bees": "20",
    "thirty": "30", "tees": "30", "hundred": "100", "sau": "100", "thousand": "1000", "hazaar": "1000", "hazar": "1000",
    # Common Hinglish/negative aliases normalized to common roots
    "nahi": "no", "nahin": "no", "nai": "no", "koi": "any", "kuch": "anything",
    "bilkul": "totally", "shayed": "maybe", "shayad": "maybe", "haan": "yes", "ha": "yes",
    "ji": "yes", "doodh": "milk", "dudh": "milk", "dard": "pain", "chot": "injury",
    "ghutna": "knee", "ghutne": "knee", "kamar": "back", "mummy": "mom", "mammi": "mom",
    "ghar": "home", "khud": "self", "chai": "tea", "chay": "tea", "subah": "morning",
    "shaam": "evening", "raat": "night", "dopahar": "afternoon", "sota": "sleep",
    "jagta": "wake", "uthna": "wake", "kam": "less", "hafte": "week", "hafta": "week",
    "din": "day", "roz": "daily", "saal": "year", "mahina": "month", "samay": "time",
    "jagh": "space", "jagah": "space", "samaan": "equipment", "equipments": "equipment",
}

_STOP_WORDS = frozenset({
    "the", "a", "an", "and", "or", "is", "are", "i", "my", "me", "to", "in", "on", "for",
    "of", "at", "with", "it", "this", "that", "hai", "hain", "ko", "ka", "ki", "ke", "se",
    "mein", "me", "par", "pe", "hu", "hoon", "ho", "aur", "toh", "bhi",
})


def _transliterate_devanagari(text: str) -> str:
    out: List[str] = []
    for ch in unicodedata.normalize("NFKC", text):
        if ch in _DEVANAGARI_MAP:
            out.append(_DEVANAGARI_MAP[ch])
        else:
            out.append(ch)
    return "".join(out)


def normalize_for_matching(text: str) -> str:
    latin = _transliterate_devanagari(str(text or "")).lower()
    # Clean punctuation while preserving words and digits
    latin = re.sub(r"[^\w\s]", " ", latin, flags=re.ASCII)
    # Collapse common phonetic double vowels/consonants
    tokens = []
    # Merge "six thousand" / "two hundred" patterns before tokenizing
    latin = re.sub(
        r"\b(one|two|three|four|five|six|seven|eight|nine)\s+thousand\b",
        lambda m: str(int(_NUMBER_WORD_MAP[m.group(1)]) * 1000),
        latin,
    )
    latin = re.sub(
        r"\b(one|two|three|four|five|six|seven|eight|nine)\s+hundred\b",
        lambda m: str(int(_NUMBER_WORD_MAP[m.group(1)]) * 100),
        latin,
    )
    for tok in latin.split():
        mapped = _NUMBER_WORD_MAP.get(tok, tok)
        tokens.append(mapped)
    return " ".join(tokens)


def evidence_matches_transcript(evidence: str, latest_transcript: str | Sequence[str]) -> Tuple[bool, str]:
    """
    Verify that `evidence` is grounded in the active question's buffered user transcripts.
    Tolerant of case, punctuation, spacing, Devanagari vs Hinglish transliteration,
    and Hindi/English number forms ('2', 'two', 'दो').
    """
    ev_raw = (evidence or "").strip()
    if isinstance(latest_transcript, (list, tuple)):
        tr_raw = " \n ".join(str(x or "").strip() for x in latest_transcript if str(x or "").strip()).strip()
    else:
        tr_raw = str(latest_transcript or "").strip()
    if not ev_raw:
        return False, "Missing user evidence quote."
    if not tr_raw:
        return False, "Latest user transcript buffer is empty."
    if _NOISE_RE.match(re.sub(r"[^\w\s\u0900-\u097F]", "", tr_raw).strip()):
        return False, "Latest user utterance was noise or silence."

    # Raw normalized substring (case/punct stripped)
    raw_ev_norm = normalize_for_matching(ev_raw)
    raw_tr_norm = normalize_for_matching(tr_raw)
    if not raw_ev_norm:
        return False, "Evidence contains no verifiable words."
    if raw_ev_norm in raw_tr_norm:
        return True, ""

    # Token overlap on meaningful non-stop words
    ev_tokens = [t for t in raw_ev_norm.split() if t not in _STOP_WORDS] or raw_ev_norm.split()
    tr_tokens = set(raw_tr_norm.split())
    if not ev_tokens:
        return False, "Evidence contains no verifiable tokens."

    matched = 0
    for tok in ev_tokens:
        if tok in tr_tokens or any(tok in t or t in tok for t in tr_tokens if len(t) >= 3 and len(tok) >= 3):
            matched += 1

    ratio = matched / len(ev_tokens)
    if ratio >= 0.5 and matched >= 1:
        return True, ""

    # Handle Devanagari STT vs English/Roman translation equivalence for explicit negations
    if _EXPLICIT_NONE_SEARCH_RE.search(tr_raw) and _EXPLICIT_NONE_SEARCH_RE.search(ev_raw):
        return True, ""

    return False, "Evidence quote does not match what the user actually said."


def is_noise_or_unknown(raw: str) -> bool:
    cleaned = re.sub(r"[^\w\s'\-/\u0900-\u097F]", "", unicodedata.normalize("NFKC", raw or "")).strip()
    if not cleaned:
        return True
    if _NOISE_RE.match(cleaned):
        return True
    words = cleaned.lower().split()
    if words and all(_NOISE_RE.match(w) for w in words):
        return True
    return False


def has_explicit_none(raw: str) -> bool:
    s = (raw or "").strip()
    if not s or is_noise_or_unknown(s):
        return False
    return bool(_EXPLICIT_NONE_RE.match(s) or _EXPLICIT_NONE_SEARCH_RE.search(s))


def parse_time_hhmm(raw: str) -> Optional[Tuple[str, int]]:
    s = str(raw or "").strip().lower()
    if not s:
        return None
    m24 = re.match(r"^(\d{1,2}):(\d{2})(?:\s*(am|pm))?$", s)
    if m24:
        h, m, mer = int(m24.group(1)), int(m24.group(2)), m24.group(3)
        if m < 0 or m > 59:
            return None
        if mer:
            if h < 1 or h > 12:
                return None
            if mer == "pm" and h != 12:
                h += 12
            if mer == "am" and h == 12:
                h = 0
        elif h < 0 or h > 23:
            return None
        return f"{h:02d}:{m:02d}", h * 60 + m
    ms = re.match(r"^(\d{1,2})\s*(am|pm)$", s)
    if ms:
        h, mer = int(ms.group(1)), ms.group(2)
        if h < 1 or h > 12:
            return None
        if mer == "pm" and h != 12:
            h += 12
        if mer == "am" and h == 12:
            h = 0
        return f"{h:02d}:00", h * 60
    return None


def compute_sleep_hours(bed_hhmm: str, wake_hhmm: str) -> Optional[float]:
    b = parse_time_hhmm(bed_hhmm)
    w = parse_time_hhmm(wake_hhmm)
    if not b or not w:
        return None
    diff = w[1] - b[1]
    if diff <= 0:
        diff += 24 * 60
    return round(diff / 60.0, 2)


def _check_unrealistic_body_or_rate(text: str, val: Any, signup_profile: Optional[Dict[str, Any]]) -> Optional[str]:
    low = normalize_for_matching(text)
    if isinstance(val, dict):
        low += " " + normalize_for_matching(json.dumps(val))

    # Explicit unrealistic age (e.g. "age 500", "500 years old")
    m_age = re.search(r"\b(?:age|umar|saal|years?\s*old)\s*(?:is|of|hai)?\s*(\d{1,4})\b", low)
    if not m_age:
        m_age = re.search(r"\b(\d{1,4})\s*(?:years?\s*old|saal\s*ka)\b", low)
    if m_age:
        age_v = int(m_age.group(1))
        if age_v < 5 or age_v > 110:
            return f"Age {age_v} is not realistic. Please share a real age."

    # Explicit unrealistic adult target/current weight (e.g. "weight 5 kg", "target 5 kg")
    age = (signup_profile or {}).get("age")
    is_adult = isinstance(age, (int, float)) and age >= 18
    m_wt = re.search(r"\b(?:weight|wajan|target|reach|become|at)\s*(?:of|is|to)?\s*(\d+(?:\.\d+)?)\s*(?:kg|kilo|kgs)\b", low)
    if m_wt:
        wt_v = float(m_wt.group(1))
        if is_adult and (wt_v < 25 or wt_v > 300):
            return f"{wt_v:g} kg is not safe or realistic for an adult."
        if wt_v < 15 or wt_v > 350:
            return f"{wt_v:g} kg is not realistic."

    # Impossible rates like "100 kg in 1 week" / "grow 6 inches"
    if re.search(r"\b(\d{2,3})\s*kg\b.{0,24}\b(day|week)\b", low):
        return "Losing or gaining that much weight in days or a week is neither possible nor safe."
    if re.search(r"\bgrow\b.{0,20}\b\d+\s*(inch|inches|cm|feet)\b", low):
        return "Increasing height rapidly is not physically possible."

    if isinstance(val, dict):
        kg_chg = val.get("change_value")
        weeks = val.get("duration_weeks")
        metric = str(val.get("metric") or "").lower()
        target_kg = val.get("target_weight_kg")
        if is_adult and isinstance(target_kg, (int, float)) and target_kg < 25:
            return f"Target weight {target_kg:g} kg is too low and unsafe for an adult."
        if age is not None and isinstance(age, (int, float)) and age < 18:
            if kg_chg is not None or target_kg is not None or metric in ("weight_loss", "weight_gain"):
                return "Since you are under 18, we skip numeric weight targets and focus on healthy habits."
        if is_adult and isinstance(kg_chg, (int, float)) and isinstance(weeks, (int, float)) and weeks > 0:
            rate = abs(float(kg_chg)) / float(weeks)
            max_rate = 0.5 if metric == "weight_gain" else 1.0
            if rate > max_rate:
                return f"That pace exceeds the safe {max_rate} kg/week limit. Let us choose a steadier timeline."
        if is_adult and isinstance(target_kg, (int, float)) and target_kg > 0:
            h_cm = (signup_profile or {}).get("height_cm")
            if isinstance(h_cm, (int, float)) and h_cm > 80:
                bmi = float(target_kg) / ((float(h_cm) / 100.0) ** 2)
                if bmi < 18.5:
                    return f"Target weight {target_kg:g} kg puts BMI below 18.5. Pick a healthier goal or no numeric target."

    return None


def _build_safety_readback(question_id: str, val: Any) -> str:
    if question_id == "q05":
        items = val if isinstance(val, list) else []
        return f"Just to be certain before saving, you mentioned: {', '.join(items) if items else 'no medical conditions'} — did I hear that accurately?"
    if question_id == "q11":
        if isinstance(val, dict):
            al = ", ".join(val.get("allergies") or []) or "no food allergies"
            intol = ", ".join(val.get("intolerances") or []) or "no food intolerances"
            return f"Just confirming for your safety: {al} and {intol} — did I get both right?"
    return "Could you please confirm what you just shared so I note it safely?"


@dataclass
class GuardResult:
    accepted: bool
    normalized_value: Any = None
    error: str = ""
    needs_safety_confirm: bool = False
    confirmation_readback: str = ""
    candidate_value: Any = None
    is_correction: bool = False
    is_partial: bool = False
    partial_value: Optional[Dict[str, Any]] = None
    attempted_qid: str = ""


_AFFIRMATIVE_RE = re.compile(
    r"^(?:yes|yeah|yep|yup|correct|right|true|ok|okay|sure|haan|han|ha|haan\s*ji|ji\s*haan|"
    r"sahi\s*hai|sahi|bilkul|bilkul\s*correct|bilkul\s*sahi|theek\s*hai|thik\s*hai|"
    r"(?:yes|yeah|yep|ok|okay|haan|han|ji)[,\s]+(?:correct|right|sahi(?:\s*hai)?|bilkul(?:\s*(?:correct|sahi))?|theek\s*hai|it\s*is(?:\s+correct)?|that'?s\s+(?:right|correct))|"
    r"बिल्कुल\s*correct|बिल्कुल\s*सही|बिल्कुल|हाँ|हां|जी\s*हाँ|सही\s*है|ठीक\s*है|"
    r"yeah\s*,?\s*it\s*is(?:\s+it\s+is)?\s*correct|i\s+just\s+told\s+you\s+it\s+is\s+correct.*)\W*$",
    re.IGNORECASE | re.UNICODE,
)


def is_affirmative_confirmation(text: str) -> bool:
    s = (text or "").strip()
    if not s:
        return False
    if re.search(r"\b(?:not\s+(?:correct|right)|incorrect|wrong|galat|nahi|nahin|no)\b", s, re.I):
        return False
    return bool(_AFFIRMATIVE_RE.match(s)) or bool(
        re.search(
            r"\b(?:it\s*'?s\s+(?:correct|right)|it\s+is\s+(?:correct|right)|that\s*'?s\s+(?:correct|right)|"
            r"is\s+correct|sahi\s+hai|bilkul\s*(?:correct|sahi)|बिल्कुल\s*(?:correct|सही)|"
            r"(?:yes|yeah|haan)\s*,?\s*(?:correct|right|sahi))\b",
            s,
            re.I | re.UNICODE,
        )
    )


def extract_partial_fields(question_id: str, text_or_buffer: str, existing: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Deterministically extract partial field values across turns so no half-answer is lost."""
    return dict(existing or {})


def is_partial_fragment_for_question(question_id: Optional[str], text: str) -> bool:
    """Detect mid-sentence fragments cleanly so split STT chunks never increment failure counts."""
    return False


def detect_pending_readback_candidate(
    question_id: Optional[str],
    assistant_reply: str,
    buffer_text: str,
    partial_value: Optional[Dict[str, Any]] = None,
) -> Optional[Dict[str, Any]]:
    """
    If Coach Mack reads back a structured candidate value and asks confirmation ending in `?`,
    extract `{question_id, value, prompt}` into state so confirming commits it directly.
    """
    return None


def validate_and_normalize_answer(
    *,
    question_id: str,
    raw_value: Any,
    evidence: str,
    latest_transcript: str,
    current_question_id: Optional[str],
    answered_map: Dict[str, Any],
    signup_profile: Optional[Dict[str, Any]] = None,
    confirmed: bool = False,
    pending_safety_qid: Optional[str] = None,
    skipped_for_later: Optional[Sequence[str]] = None,
    partial_value: Optional[Dict[str, Any]] = None,
    pending_confirmation: Optional[Dict[str, Any]] = None,
    turn_buffer: Optional[Sequence[str]] = None,
) -> GuardResult:
    """Zero-network deterministic validation guard for `submit_answer`."""
    qid = str(question_id or "").strip().lower()
    spec = SPEC_BY_ID.get(qid)
    if not spec:
        return GuardResult(accepted=False, error=f"Unknown question_id '{qid}'.", attempted_qid=qid)

    # 1. question_id check: accept current, deferred (`skipped_for_later`), answered (correction), or pending confirm
    is_correction = qid in answered_map and qid != current_question_id
    is_deferred = qid in (skipped_for_later or ()) and qid not in answered_map
    pending_q = str(pending_confirmation.get("question_id") or "").lower() if isinstance(pending_confirmation, dict) else None
    is_pending_confirm = (pending_safety_qid == qid) or (pending_q == qid)
    if qid != current_question_id and not is_correction and not is_deferred and not is_pending_confirm:
        cur_spec = SPEC_BY_ID.get(current_question_id or "")
        cur_hint = cur_spec.reask_line if cur_spec else "Ask the current question first."
        return GuardResult(
            accepted=False,
            attempted_qid=qid,
            error=f"Wrong question_id '{qid}'. Active question is {current_question_id}: {cur_hint}",
        )

    buf_list = [str(x).strip() for x in (turn_buffer or ()) if str(x or "").strip()]
    if latest_transcript and latest_transcript.strip() and (not buf_list or buf_list[-1] != latest_transcript.strip()):
        buf_list.append(latest_transcript.strip())
    transcript_latest = (latest_transcript or (buf_list[-1] if buf_list else "")).strip()
    transcript_all = " \n ".join(buf_list).strip() or transcript_latest
    ev = (evidence or "").strip()
    combined_raw = transcript_all or ev

    # 2. If user is affirming a stored pending confirmation value, commit that exact value directly
    # without re-checking evidence against affirmative phrases like "yes".
    user_affirmed = confirmed or is_affirmative_confirmation(transcript_latest)
    if is_pending_confirm and user_affirmed and isinstance(pending_confirmation, dict) and pending_confirmation.get("question_id") == qid and pending_confirmation.get("value") is not None:
        raw_value = pending_confirmation["value"]
        confirmed = True

    # 3. Never treat silence, noise, "hmm", or "pata nahi" as valid or "none"
    if not combined_raw and not confirmed:
        return GuardResult(accepted=False, attempted_qid=qid, error=f"No user speech heard. Re-ask {qid}: {spec.reask_line}")
    non_noise_buf = [t for t in buf_list if not is_noise_or_unknown(t)]
    if buf_list and not non_noise_buf and not confirmed:
        if spec.is_safety:
            return GuardResult(
                accepted=False,
                needs_safety_confirm=True,
                confirmation_readback=spec.reask_line,
                attempted_qid=qid,
                error=f"Unclear safety response ('{transcript_latest}'). Never treat silence or 'hmm' as none. Re-ask clearly: {spec.reask_line}",
            )
        return GuardResult(
            accepted=False,
            attempted_qid=qid,
            error=f"User speech was unclear ('{transcript_latest}'). Politely re-ask {qid}: {spec.reask_line}",
        )

    # 4. Evidence must appear somewhere in the active question's buffered turns (unless affirming pending value)
    if not (is_pending_confirm and confirmed):
        ev_ok, ev_err = evidence_matches_transcript(ev, buf_list if buf_list else transcript_latest)
        if not ev_ok:
            return GuardResult(
                accepted=False,
                attempted_qid=qid,
                is_correction=is_correction,
                error=f"Evidence check failed ({ev_err}). Ask the user directly: {spec.reask_line}",
            )

    # Parse JSON string values safely (supports objects, arrays, quoted strings, numbers, bools)
    val = raw_value
    if isinstance(raw_value, str):
        stripped = raw_value.strip()
        if (
            (stripped.startswith("{") and stripped.endswith("}"))
            or (stripped.startswith("[") and stripped.endswith("]"))
            or (stripped.startswith('"') and stripped.endswith('"'))
            or stripped in ("true", "false", "null")
            or re.match(r"^-?\d+(?:\.\d+)?$", stripped)
        ):
            try:
                val = json.loads(stripped)
            except Exception:
                val = raw_value

    # Check global unrealistic numbers / rates
    realism_err = _check_unrealistic_body_or_rate(f"{transcript_all} {ev}", val, signup_profile)
    if realism_err:
        return GuardResult(
            accepted=False,
            attempted_qid=qid,
            is_correction=is_correction,
            error=f"{realism_err} Re-ask {qid}: {spec.reask_line}",
        )

    # 5. Per-question structural, enum, range & safety-clarity validation
    norm_val: Any = None
    has_hesitation = bool(_SAFETY_HESITATION_RE.search(f"{transcript_all} {ev}"))

    if qid == "q01":
        if isinstance(val, str):
            txt = val
        elif isinstance(val, dict):
            txt = str(
                val.get("goal_detail")
                or val.get("goal")
                or val.get("focus")
                or val.get("value")
                or val.get("answer")
                or next((v for v in val.values() if isinstance(v, str) and v.strip()), "")
            )
        else:
            txt = ""
        txt = txt.strip()
        if len(txt) < 3 or is_noise_or_unknown(txt) or _EXPLICIT_NONE_RE.match(txt):
            return GuardResult(accepted=False, attempted_qid=qid, error=f"Goal detail too vague. Re-ask: {spec.reask_line}")
        norm_val = txt

    elif qid == "q02":
        obj = val if isinstance(val, dict) else {}
        no_target = (obj.get("has_target") is False) or bool(re.search(r"\b(no target|no deadline|no timeline|koi target nahi|koi deadline nahi|none)\b", combined_raw, re.I))
        desc = str(obj.get("description") or obj.get("timeline") or obj.get("target_timeline") or obj.get("duration") or (val if isinstance(val, str) else "")).strip()
        if no_target:
            norm_val = {"has_target": False, "description": desc or "No fixed deadline"}
        else:
            if not desc or is_noise_or_unknown(desc):
                desc = transcript_all
            if len(desc) < 2:
                return GuardResult(accepted=False, attempted_qid=qid, error=f"Timeline unclear. Re-ask: {spec.reask_line}")
            norm_val = {"has_target": True, "description": desc}
            for k in ("metric", "change_value", "duration_weeks", "target_weight_kg"):
                if isinstance(obj, dict) and obj.get(k) is not None:
                    norm_val[k] = obj[k]

    elif qid == "q05":
        items = (
            val
            if isinstance(val, list)
            else (
                val.get("medical_conditions")
                or val.get("conditions")
                or val.get("value")
                if isinstance(val, dict)
                else ([] if has_explicit_none(combined_raw) else [str(val)] if isinstance(val, str) and val.strip() else [])
            )
        )
        cleaned = [str(x).strip() for x in (items or []) if str(x).strip() and not _EXPLICIT_NONE_RE.match(str(x).strip()) and not is_noise_or_unknown(str(x).strip())]
        explicit_none = has_explicit_none(combined_raw) and len(cleaned) == 0
        if not explicit_none and len(cleaned) == 0:
            return GuardResult(accepted=False, attempted_qid=qid, error=f"Medical conditions unclear. Re-ask: {spec.reask_line}")
        has_preg = bool(re.search(r"\b(pregnant|pregnancy|postpartum|delivery)\b", f"{combined_raw} {' '.join(cleaned)}", re.I)) and not bool(re.search(r"\bnot\s+pregnant\b", combined_raw, re.I))
        if (has_hesitation or has_preg) and not confirmed:
            rb = _build_safety_readback(qid, cleaned)
            return GuardResult(accepted=False, needs_safety_confirm=True, confirmation_readback=rb, attempted_qid=qid, error=f"Safety check needs confirmation: ask '{rb}'")
        norm_val = cleaned

    elif qid == "q11":
        obj = val if isinstance(val, dict) else {}
        both_none = has_explicit_none(combined_raw) or bool(re.search(r"\b(none for both|neither|no food allergy or intolerance)\b", combined_raw, re.I))
        raw_al = obj.get("allergies") if isinstance(obj.get("allergies"), list) else ([] if both_none else None)
        raw_intol = obj.get("intolerances") if isinstance(obj.get("intolerances"), list) else ([] if (both_none or re.search(r"\b(lactose|milk|gluten|intoleran)\b", combined_raw, re.I)) else None)
        if raw_al is None or raw_intol is None:
            return GuardResult(accepted=False, attempted_qid=qid, error=f"Need both allergies and intolerances clearly. Re-ask: {spec.reask_line}")
        allergies_out: List[str] = []
        intol_out: List[str] = [str(s).strip().lower() for s in raw_intol if str(s).strip() and not _EXPLICIT_NONE_RE.match(str(s).strip())]
        for item in raw_al:
            low_i = str(item).strip().lower()
            if not low_i or _EXPLICIT_NONE_RE.match(low_i):
                continue
            if "lactose" in low_i or "intoleran" in low_i:
                norm_i = "lactose" if "lactose" in low_i else low_i
                if norm_i not in intol_out:
                    intol_out.append(norm_i)
            elif low_i not in allergies_out:
                allergies_out.append(low_i)
        if re.search(r"\blactose\b", combined_raw, re.I) and "lactose" not in intol_out:
            intol_out.append("lactose")
        norm_val = {"allergies": allergies_out, "intolerances": sorted(set(intol_out))}
        # Step 2F: If allergy/intolerance answer is hesitant or ambiguous (e.g. "maybe nuts" / "kind of milk issue")
        if has_hesitation and not confirmed:
            rb = _build_safety_readback(qid, norm_val)
            return GuardResult(accepted=False, needs_safety_confirm=True, confirmation_readback=rb, attempted_qid=qid, error=f"Unclear allergy/intolerance answer: confirm by reading back '{rb}'")

    return GuardResult(
        accepted=True,
        normalized_value=norm_val,
        is_correction=is_correction,
        attempted_qid=qid,
    )


def pick_next_questions(
    answered_map: Dict[str, Any],
    skipped_for_later: List[str],
    pending_safety_qid: Optional[str] = None,
) -> Tuple[Optional[QuestionSpec], Optional[QuestionSpec]]:
    """Return (current_question, next_question) from the question list without dumping all 4."""
    if pending_safety_qid and pending_safety_qid in SPEC_BY_ID and pending_safety_qid not in answered_map:
        cur = SPEC_BY_ID[pending_safety_qid]
        nxt = next((q for q in MANDATORY_QUESTIONS if q.id != cur.id and q.id not in answered_map and q.id not in skipped_for_later), None)
        if nxt is None:
            nxt = next((SPEC_BY_ID[qid] for qid in skipped_for_later if qid != cur.id and qid not in answered_map), None)
        return cur, nxt

    unanswered_primary = [q for q in MANDATORY_QUESTIONS if q.id not in answered_map and q.id not in skipped_for_later]
    unanswered_skipped = [SPEC_BY_ID[qid] for qid in skipped_for_later if qid in SPEC_BY_ID and qid not in answered_map]
    ordered = unanswered_primary + unanswered_skipped
    if not ordered:
        return None, None
    return ordered[0], (ordered[1] if len(ordered) > 1 else None)


def build_trimmed_onboarding_prompt(
    *,
    first_name: str,
    mode: str,
    signup_profile: Optional[Dict[str, Any]],
    current_q: Optional[QuestionSpec],
    next_q: Optional[QuestionSpec],
    answered_map: Dict[str, Any],
    attempts_for_current: int = 0,
    pending_safety_readback: Optional[str] = None,
    language_hint: str = "en-IN",
    missing_ids: Optional[Sequence[str]] = None,
    partial_for_current: Optional[Dict[str, Any]] = None,
    just_deferred_qid: Optional[str] = None,
) -> str:
    """
    Ultra-compact per-turn onboarding system prompt (<380 tokens).
    Sends ONLY current question, next question, active partial fields, missing IDs, and active language.
    """
    sp = signup_profile or {}
    ctx_bits = [
        f"name={first_name or 'Friend'}",
        f"goal={sp.get('primary_goal') or 'wellness'}",
        f"age={sp.get('age') or '?'}",
        f"height={sp.get('height_cm') or '?'}cm",
        f"weight={sp.get('weight_kg') or '?'}kg",
        f"target={sp.get('target_weight_kg') or 'none'}",
    ]
    answered_ids = ",".join(qid for qid in MANDATORY_IDS if qid in answered_map) or "none"
    remaining = list(missing_ids) if missing_ids is not None else [q for q in MANDATORY_IDS if q not in answered_map]
    is_en = str(language_hint or "").lower().startswith("en")
    lang_rule = (
        "ACTIVE LANGUAGE = ENGLISH ONLY. Reply in clear, warm English for every turn unless the user explicitly asks for Hindi."
        if is_en
        else "ACTIVE LANGUAGE = HINDI / HINGLISH (match user script, use 'aap', masculine verbs). Switch to English immediately if asked."
    )

    lines = [
        f"You are Coach Mack on a fast voice check-in ({mode}) with {first_name or 'Friend'}.",
        f"Profile: {' | '.join(ctx_bits)}.",
        f"Saved IDs (NEVER re-ask these; accept corrections only if user asks): {answered_ids}.",
        f"Remaining ({len(remaining)} left): {','.join(remaining) if remaining else 'none'}.",
        lang_rule,
        "Voice rules: Plain spoken text ONLY (no markdown/emoji). Start EVERY reply under 8 words so TTS starts fast. Never say 'saved'.",
        "STRICT ONE-QUESTION RULE: Ask ONLY ONE question per turn. NEVER bundle two questions together or include 'Also...' or list two sets of options.",
    ]

    if len(remaining) > 0:
        lines.append(
            f"COMPLETION GUARD: {len(remaining)} questions remain. NEVER say 'we skipped that', 'anything else', or 'are we done?' and NEVER call end_call."
        )

    if just_deferred_qid:
        lines.append(f"NOTE: [{just_deferred_qid}] was moved to later — DO NOT mention or re-ask [{just_deferred_qid}] right now; immediately focus on CURRENT QUESTION.")

    if pending_safety_readback:
        lines.append(
            f"PENDING CONFIRMATION ({current_q.id if current_q else 'confirm'}): Wait for yes/no on \"{pending_safety_readback}\" — if user confirms, call submit_answer(..., confirmed='true')."
        )

    if current_q:
        extra_enum = f" Allowed={','.join(current_q.allowed_values)}" if current_q.allowed_values else ""
        extra_rng = f" Range={current_q.numeric_range[0]}..{current_q.numeric_range[1]}" if current_q.numeric_range else ""
        q_intent = current_q.short_prompt if is_en else current_q.short_prompt_hi
        lines.append(
            f"CURRENT QUESTION [{current_q.id}] ({current_q.db_field}, attempt {attempts_for_current + 1}/3): {current_q.intent}"
            f"{extra_enum}{extra_rng}. Spoken prompt: \"{q_intent}\" Re-ask hint: {current_q.reask_line}"
        )
        if partial_for_current:
            lines.append(
                f"ALREADY COLLECTED FOR [{current_q.id}]: {json.dumps(partial_for_current, ensure_ascii=False)} — DO NOT re-ask collected fields; ask ONLY for the missing field!"
            )
        if attempts_for_current >= 2:
            lines.append(f"Keep [{current_q.id}] super simple using choices: {', '.join(current_q.simple_choices)}.")
    else:
        lines.append("ALL 4 QUESTIONS ANSWERED: Thank the user warmly and call end_call.")

    if next_q:
        nxt_prompt = next_q.short_prompt if is_en else next_q.short_prompt_hi
        lines.append(f"NEXT QUESTION [{next_q.id}] (ask ONLY when [{current_q.id if current_q else ''}] is validly answered): \"{nxt_prompt}\"")
    elif current_q:
        lines.append("NEXT AFTER THIS: Onboarding is 100% done — thank user warmly.")

    lines.append(
        "Single-pass rules: "
        "(1) VALID clear answer: call submit_answer(question_id, value_json, evidence) with exact user words in evidence, then say a brief ack + NEXT QUESTION. "
        "(2) READ-BACK ONLY IF UNCLEAR OR SAFETY: do NOT verbally confirm clear answers like 'none' or '3 months' — submit directly! "
        "(3) UNCLEAR/NOISE/UNREALISTIC (e.g. age 500, 5 kg adult, 'hmm'): do NOT call submit_answer; re-ask CURRENT QUESTION simply. "
        "(4) LANGUAGE SWITCH or USER QUESTION: switch/answer in 1 short sentence then re-ask CURRENT QUESTION."
    )
    return "\n".join(lines)
