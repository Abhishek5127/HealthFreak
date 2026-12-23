"""
Coach Mack Single-Pass Onboarding Spec, Zero-Network Code Guard, and Trimmed Prompt Builder.

Defines the 19 mandatory onboarding questions in code, validates LLM tool calls against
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
        id="q06",
        order=4,
        db_field="injuries",
        profile_columns=("injuries",),
        value_type="array",
        none_valid=True,
        is_safety=True,
        intent="Current pain or joint injuries (knee, back, shoulder, neck, ankle, or none).",
        short_prompt="Do you have any current pain or injury, like in your knee, back, or shoulder?",
        short_prompt_hi="क्या आपको अभी किसी joint में दर्द या पुरानी चोट है, जैसे घुटने, कमर या कंधे में?",
        reask_line="Do you have any joint pain or injury right now, like knee pain, or say no pain?",
        reask_line_hi="बताएं कि कहीं दर्द या चोट है, जैसे knee pain, या कोई दर्द नहीं बोलें।",
        simple_choices=("No pain or injury", "Knee pain", "Lower back pain", "Shoulder pain"),
    ),
    QuestionSpec(
        id="q07",
        order=5,
        db_field="exercise_risk",
        profile_columns=("exercise_risk",),
        value_type="object",
        none_valid=True,
        is_safety=True,
        intent="Both checks required: doctor_restricted (bool) and symptoms (chest pain/dizziness/breathlessness or []).",
        short_prompt="Has a doctor restricted exercise for you, and do you ever get chest pain or dizziness?",
        short_prompt_hi="क्या कभी doctor ने exercise से मना किया है, और क्या कभी chest pain या चक्कर आते हैं?",
        reask_line="Please answer both: any doctor restriction, and any chest pain or dizziness?",
        reask_line_hi="दोनों बताएं: क्या doctor ने मना किया है, और क्या chest pain या चक्कर आते हैं?",
        simple_choices=("No to both", "Doctor restricted exercise", "Get chest pain or dizziness"),
    ),
    QuestionSpec(
        id="q09",
        order=6,
        db_field="recent_surgery",
        profile_columns=("recent_surgery",),
        value_type="object",
        none_valid=True,
        is_safety=True,
        intent="Recent surgery or major illness: {has: bool, what?: str, when?: str}.",
        short_prompt="Have you had any recent surgery or major illness, or none?",
        short_prompt_hi="क्या पिछले 1-2 साल में कोई surgery या बड़ी बीमारी हुई है, या नहीं?",
        reask_line="Have you had any recent surgery or major illness? Tell me what and when, or say no.",
        reask_line_hi="हाल में कोई surgery या बड़ी बीमारी हुई है तो क्या और कब हुई बताएं, वरना नहीं बोलें।",
        simple_choices=("No recent surgery", "Surgery within 6 months", "Surgery over 1 year ago"),
    ),
    QuestionSpec(
        id="q11",
        order=7,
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
    QuestionSpec(
        id="q13",
        order=8,
        db_field="food_exclusions",
        profile_columns=("food_exclusions",),
        value_type="array",
        none_valid=True,
        is_safety=False,
        intent="Specific foods the user dislikes or avoids (or none).",
        short_prompt="Are there any foods you dislike or want to exclude, or nothing to avoid?",
        short_prompt_hi="क्या कोई ऐसा खाना है जो आपको बिल्कुल पसंद नहीं या avoid करते हैं?",
        reask_line="Name any foods you want left out of your plan, like karela or mushrooms, or say none.",
        reask_line_hi="जो चीज़ें खाने में नहीं चाहिए उनके नाम बताएं, जैसे करेला, या सब चलता है बोलें।",
        simple_choices=("No exclusions", "Avoid karela", "Avoid mushrooms or seafood"),
    ),
    QuestionSpec(
        id="q14",
        order=9,
        db_field="food_source",
        profile_columns=("food_source",),
        value_type="enum_array",
        allowed_values=("self", "family", "mess_tiffin", "outside", "other"),
        none_valid=False,
        is_safety=False,
        intent="Who prepares meals: one or more of self, family, mess_tiffin, outside, other.",
        short_prompt="Who usually cooks your meals — yourself, family, a tiffin/mess, or outside food?",
        short_prompt_hi="आपका रोज़ का खाना कौन बनाता है — आप खुद, family, mess/tiffin, या बाहर से?",
        reask_line="Choose who makes most meals: yourself, family, mess/tiffin, or ordering outside.",
        reask_line_hi="बताएं खाना कौन बनाता है: आप खुद, family, mess/tiffin, या बाहर से।",
        simple_choices=("Self", "Family", "Mess / tiffin", "Outside"),
    ),
    QuestionSpec(
        id="q16",
        order=10,
        db_field="meal_timings",
        profile_columns=("meal_timings",),
        value_type="array",
        none_valid=False,
        is_safety=False,
        intent="Usual times for breakfast, lunch, dinner (skipped meals allowed; >=1 active meal).",
        short_prompt="Roughly what times do you eat breakfast, lunch, and dinner?",
        short_prompt_hi="आप आमतौर पर किस समय breakfast, lunch और dinner करते हैं?",
        reask_line="Share rough meal times, like breakfast 9 AM, lunch 1:30 PM, dinner 8:30 PM.",
        reask_line_hi="खाने का मोटा समय बताएं, जैसे सुबह 9, दोपहर 1:30 और रात 8:30 बजे।",
        simple_choices=("9 AM, 1:30 PM, 8:30 PM", "Skip breakfast, 1 PM, 9 PM", "Morning, noon, night"),
    ),
    QuestionSpec(
        id="q18",
        order=11,
        db_field="caffeine_and_sugar",
        profile_columns=("caffeine_cups_per_day", "sugar_intake"),
        value_type="object",
        allowed_values=("none", "low", "moderate", "high"),
        numeric_range=(0, 15),
        none_valid=False,
        is_safety=False,
        intent="Both daily tea/coffee cups (0-15) and sugar intake (none, low, moderate, high).",
        short_prompt="How many cups of chai or coffee daily, and is sugar none, low, moderate, or high?",
        short_prompt_hi="दिन में कितने cup चाय या coffee पीते हैं, और मीठा none, low, moderate या high है?",
        reask_line="Tell me daily chai/coffee cups (0-15) and sugar level (none, low, moderate, high).",
        reask_line_hi="रोज़ के chai/coffee cups (0-15) और मीठा (none, low, moderate, high) दोनों बताएं।",
        simple_choices=("2 cups, low sugar", "0 cups, no sugar", "2 cups, moderate sugar"),
    ),
    QuestionSpec(
        id="q19",
        order=12,
        db_field="food_budget",
        profile_columns=("food_budget",),
        value_type="object",
        allowed_values=("day", "week", "month"),
        numeric_range=(1, 1000000),
        none_valid=True,
        is_safety=False,
        intent="Comfortable INR food budget with period (day/week/month) or no_limit.",
        short_prompt="What weekly or monthly food budget feels comfortable, or no strict limit?",
        short_prompt_hi="खाने के लिए हफ्ते या महीने का budget कितना ठीक रहता है, या कोई limit नहीं?",
        reask_line="Give a rupee budget per week or month like 6000 per month, or say no limit.",
        reask_line_hi="हफ्ते या महीने का budget बताएं जैसे 6000 महीने का, या no limit बोलें।",
        simple_choices=("No limit", "1500 per week", "6000 per month"),
    ),
    QuestionSpec(
        id="q21",
        order=13,
        db_field="workout_days_per_week",
        profile_columns=("workout_days_per_week",),
        value_type="int",
        numeric_range=(1, 7),
        none_valid=False,
        is_safety=False,
        intent="Single whole number of workout days per week from 1 to 7.",
        short_prompt="How many days a week can you work out, from 1 to 7?",
        short_prompt_hi="आप हफ्ते में कितने दिन workout कर सकते हैं, 1 से 7 के बीच एक number बताएं?",
        reask_line="Pick one exact number of days per week from 1 to 7, like 3 or 4 days.",
        reask_line_hi="1 से 7 के बीच एक पक्का number बताएं, जैसे 3 या 4 दिन।",
        simple_choices=("3 days", "4 days", "5 days"),
    ),
    QuestionSpec(
        id="q23",
        order=14,
        db_field="home_space_and_equipment",
        profile_columns=("equipment", "space"),
        value_type="object",
        allowed_values=("small", "medium", "large"),
        none_valid=False,
        is_safety=False,
        intent="Equipment access (list or none/bodyweight) + space (small, medium, large, or gym->large).",
        short_prompt="What workout equipment do you have (or none), and is your space small, medium, or large?",
        short_prompt_hi="आपके पास workout का क्या सामान है (या नहीं), और जगह small, medium या large है?",
        reask_line="Tell me your equipment (or no equipment) and workout space (small, medium, or large).",
        reask_line_hi="सामान (या कोई equipment नहीं) और जगह (small, medium, या large) दोनों बताएं।",
        simple_choices=("No equipment, small space", "No equipment, medium space", "Gym access"),
    ),
    QuestionSpec(
        id="q24",
        order=15,
        db_field="workout_preference",
        profile_columns=("workout_preference",),
        value_type="enum_array",
        allowed_values=("yoga", "strength", "cardio", "mixed"),
        none_valid=False,
        is_safety=False,
        intent="Preferred workout style: one or more of yoga, strength, cardio, mixed.",
        short_prompt="Which workout style do you enjoy — yoga, strength, cardio, or mixed?",
        short_prompt_hi="आपको कौन सा workout style पसंद है — yoga, strength, cardio, या mixed?",
        reask_line="Pick one or more workout styles: yoga, strength, cardio, or mixed.",
        reask_line_hi="इनमें से चुनें: yoga, strength, cardio, या mixed।",
        simple_choices=("Strength", "Cardio", "Yoga", "Mixed"),
    ),
    QuestionSpec(
        id="q25",
        order=16,
        db_field="workout_time",
        profile_columns=("workout_time",),
        value_type="object",
        allowed_values=("morning", "afternoon", "evening", "night", "flexible"),
        none_valid=False,
        is_safety=False,
        intent="Preferred time slot: morning, afternoon, evening, night, or flexible.",
        short_prompt="What time of day works best for workouts — morning, evening, or flexible?",
        short_prompt_hi="workout के लिए कौन सा समय सही रहेगा — morning, evening, या flexible?",
        reask_line="Pick one workout slot: morning, afternoon, evening, night, or flexible.",
        reask_line_hi="एक समय चुनें: morning, afternoon, evening, night, या flexible।",
        simple_choices=("Morning", "Evening", "Flexible"),
    ),
    QuestionSpec(
        id="q27",
        order=17,
        db_field="sleep",
        profile_columns=("sleep",),
        value_type="object",
        allowed_values=("good", "average", "poor"),
        numeric_range=(1, 20),
        none_valid=False,
        is_safety=False,
        intent="Bed time, wake time, and sleep quality (good, average, or poor).",
        short_prompt="When do you usually sleep and wake up, and is sleep quality good, average, or poor?",
        short_prompt_hi="आप कितने बजे सोते और जागते हैं, और नींद good, average, या poor कैसी रहती है?",
        reask_line="Share your sleep time, wake time (e.g. 11 PM to 7 AM), and quality: good, average, or poor.",
        reask_line_hi="सोने-जागने का समय (जैसे 11 PM से 7 AM) और quality (good, average, poor) बताएं।",
        simple_choices=("11 PM to 7 AM, good", "12 AM to 7 AM, average", "Late night, poor"),
    ),
    QuestionSpec(
        id="q28",
        order=18,
        db_field="occupation_activity",
        profile_columns=("occupation_activity",),
        value_type="object",
        allowed_values=("desk", "field", "student", "homemaker", "physical_labour", "other"),
        none_valid=False,
        is_safety=False,
        intent="Daytime activity category (desk, field, student, homemaker, physical_labour, other).",
        short_prompt="How is your typical day — desk job, field work, student, homemaker, or physical work?",
        short_prompt_hi="आपका दिन का काम कैसा रहता है — desk job, field work, student, homemaker, या physical work?",
        reask_line="Pick your routine: desk, field, student, homemaker, physical_labour, or other.",
        reask_line_hi="बताएं दिन कैसा बीतता है: desk job, field work, student, homemaker, या कुछ और।",
        simple_choices=("Desk job", "Student", "Field work", "Homemaker"),
    ),
    QuestionSpec(
        id="q30",
        order=19,
        db_field="substance_use",
        profile_columns=("substance_use",),
        value_type="object",
        allowed_values=("none", "occasional", "regular"),
        none_valid=True,
        is_safety=False,
        intent="All three: smoking, alcohol, tobacco (each: none, occasional, or regular).",
        short_prompt="Last one: do you use smoking, alcohol, or tobacco — none, occasional, or regular?",
        short_prompt_hi="आखिरी सवाल: smoking, alcohol या tobacco लेते हैं — हर एक में none, occasional, या regular?",
        reask_line="Please state none, occasional, or regular for smoking, alcohol, and tobacco (or none for all).",
        reask_line_hi="smoking, alcohol और tobacco के लिए none, occasional या regular बताएं।",
        simple_choices=("None for all three", "Occasional alcohol, none for others", "Prefer to say none/occasional/regular"),
    ),
]

SPEC_BY_ID: Dict[str, QuestionSpec] = {q.id: q for q in MANDATORY_QUESTIONS}
MANDATORY_IDS: Tuple[str, ...] = tuple(q.id for q in MANDATORY_QUESTIONS)

SAFETY_QUESTION_IDS = frozenset({"q05", "q06", "q07", "q09", "q11"})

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
    if question_id == "q06":
        items = val if isinstance(val, list) else []
        if not items:
            return "Just checking — you have no current pain or joint injury right now, right?"
        parts = [f"{i.get('body_part', i)} ({i.get('note', '')})" if isinstance(i, dict) else str(i) for i in items]
        return f"Before I note that down, you mentioned pain or injury in: {', '.join(parts)} — is that accurate?"
    if question_id == "q07":
        return "Just to make sure for your safety: has any doctor restricted exercise, or do you get chest pain or dizziness?"
    if question_id == "q09":
        if isinstance(val, dict) and val.get("has"):
            return f"Just checking: you had {val.get('what', 'surgery')} around {val.get('when', 'recently')}, correct?"
        return "Just double-checking for safety: no recent surgery or major illness, right?"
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

_EQUIP_NONE_STR_RE = re.compile(
    r"^(none|no|nothing|nil|na|n/a|no\s*equipments?|zero\s*equipment|bodyweight(?:\s+only)?|"
    r"koi\s+equipment\s+nahi(?:n)?|kuch\s+nahi|कोई\s+equipment\s+नहीं|कोई\s+सामान\s+नहीं)$",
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


def _normalize_q23_equipment_field(raw_eq: Any, buffer_text: str) -> Tuple[Optional[List[str]], bool]:
    """Return (equipment_list_or_None, mentions_gym)."""
    mentions_gym = bool(re.search(r"\bgym\b", buffer_text, re.I)) and not bool(re.search(r"\bno gym\b", buffer_text, re.I))
    if isinstance(raw_eq, list):
        cleaned = [str(x).strip().lower() for x in raw_eq if str(x).strip()]
        if len(cleaned) == 1 and _EQUIP_NONE_STR_RE.match(cleaned[0]):
            return [], mentions_gym
        return cleaned, mentions_gym
    if isinstance(raw_eq, str):
        st = raw_eq.strip()
        if _EQUIP_NONE_STR_RE.match(st):
            return [], mentions_gym
        if st:
            parts = [p.strip().lower() for p in re.split(r",|\band\b", st) if p.strip() and not _EQUIP_NONE_STR_RE.match(p.strip())]
            return parts, mentions_gym
    if mentions_gym:
        return ["dumbbell", "barbell"], True
    if re.search(
        r"\b(?:do not have any equipments?|don'?t have any equipments?|no equipments?|zero equipment|"
        r"nothing at home|bodyweight only|koi equipment nahi|kuch nahi)\b|"
        r"कोई\s*(?:भी\s*)?(?:equipment|सामान)\s*नहीं",
        buffer_text,
        re.I | re.UNICODE,
    ):
        return [], False
    return None, False


def extract_partial_fields(question_id: str, text_or_buffer: str, existing: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """Deterministically extract partial field values across turns so no half-answer is lost."""
    out = dict(existing or {})
    txt = str(text_or_buffer or "").strip()
    if not txt:
        return out
    flat = " ".join(txt.splitlines()).strip()
    norm = normalize_for_matching(flat)
    if question_id == "q23":
        eq, mentions_gym = _normalize_q23_equipment_field(None, flat)
        if eq is not None:
            out["equipment"] = eq
        m_sp = re.search(r"\b(small|medium|large)\b", flat, re.I)
        if m_sp:
            out["space"] = m_sp.group(1).lower()
        elif mentions_gym and "space" not in out:
            out["space"] = "large"
    elif question_id == "q18":
        m_wk = re.search(r"\b(\d+(?:\.\d+)?)\s*(?:cups?|mugs?|chay|tea|coffee)?\b.{0,80}\b(?:in a week|per week|weekly|a week|week|hafte)\b", norm, re.I)
        m_day = re.search(r"\b(\d+(?:\.\d+)?)\s*(?:cups?|mugs?)\b.{0,40}\b(?:per day|daily|a day|day|roz)\b", norm, re.I)
        if m_wk:
            wk = float(m_wk.group(1))
            if 0 <= wk <= 105:
                out["caffeine_period"] = "week"
                out["caffeine_cups_per_week"] = wk
                out["caffeine_cups_per_day"] = 0.0 if wk == 0 else max(0.1, round(wk / 7.0, 2))
                out.pop("pending_cups_raw", None)
        elif m_day:
            dy = float(m_day.group(1))
            if 0 <= dy <= 15:
                out["caffeine_period"] = "day"
                out["caffeine_cups_per_day"] = round(dy, 1)
                out.pop("pending_cups_raw", None)
        else:
            m_bare = re.search(r"\b(\d+(?:\.\d+)?)\b", norm)
            if m_bare and "caffeine_cups_per_day" not in out:
                cnt = float(m_bare.group(1))
                if 0 <= cnt <= 15:
                    out["pending_cups_raw"] = cnt
        m_sug = re.search(r"\b(no sugar|zero sugar|without sugar|sugar none|low sugar|moderate sugar|medium sugar|high sugar)\b", norm, re.I)
        if m_sug:
            w = m_sug.group(1).lower()
            out["sugar_intake"] = "none" if ("no " in w or "zero" in w or "without" in w or "none" in w) else ("low" if "low" in w else ("moderate" if ("moderate" in w or "medium" in w) else "high"))
        else:
            m_tsp = re.search(r"\b(\d+(?:\.\d+)?)\s*(?:teaspoons?|spoons?|tsp|chamach|chammach)\b.{0,20}\bsugar\b|\bsugar\b.{0,20}\b(\d+(?:\.\d+)?)\s*(?:teaspoons?|spoons?|tsp|chamach|chammach)\b", norm, re.I)
            if m_tsp:
                tsp = float(m_tsp.group(1) or m_tsp.group(2))
                out["sugar_intake"] = "none" if tsp == 0 else ("low" if tsp <= 1 else ("moderate" if tsp <= 2 else "high"))
    elif question_id == "q27":
        m_qual = re.search(r"\b(good|average|poor)\b", flat, re.I)
        if m_qual:
            out["quality"] = m_qual.group(1).lower()
    return out


def is_partial_fragment_for_question(question_id: Optional[str], text: str) -> bool:
    """Detect mid-sentence fragments cleanly so split STT chunks never increment failure counts."""
    qid = (question_id or "").lower()
    raw = (text or "").strip()
    if not qid or not raw:
        return False
    norm = normalize_for_matching(raw)
    if qid == "q18":
        return bool(
            re.search(r"\b(?:tea|chai|chay|coffee|mug|mugs|cup|cups|sugar|teaspoon|tsp|in a week|per week|per day|daily|weekly)\b", norm, re.I)
            or re.match(r"^(?:around|about|like|usually)?\s*\d+(?:\.\d+)?\s*\W*$", norm)
        )
    if qid == "q23":
        return bool(re.search(r"\b(?:equipment|equipments|dumbbell|barbell|mat|band|gym|space|small|medium|large|home|room|samaan|jagah|bodyweight)\b", norm, re.I))
    if qid == "q27":
        return bool(re.search(r"\b(?:sleep|wake|woke|bed|night|morning|pm|am|good|average|poor|sota|jagta|neend)\b|\d{1,2}:\d{2}", norm, re.I))
    return False


def detect_pending_readback_candidate(
    question_id: Optional[str],
    assistant_reply: str,
    buffer_text: str,
    partial_value: Optional[Dict[str, Any]] = None,
) -> Optional[Dict[str, Any]]:
    """
    If Coach Mack reads back a structured candidate value and asks confirmation ending in `?`,
    extract `{question_id, value, prompt}` into state so user saying 'बिल्कुल correct' commits it directly.
    """
    if not question_id or not assistant_reply or "?" not in assistant_reply:
        return None
    low_a = assistant_reply.lower()
    is_confirm_q = bool(re.search(r"(is that (?:correct|right)|correct\?|right\?|सही है\?|sahi hai\?|confirm\??)", low_a))
    if not is_confirm_q:
        return None

    if question_id == "q27":
        m_bed = re.search(r"(?:bed\s*time|sleep(?:\s+around|\s+at)?)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)", low_a, re.I)
        m_wake = re.search(r"(?:wake\s*time|wake(?:\s+up)?(?:\s+around|\s+at)?)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)", low_a, re.I)
        m_qual = re.search(r"(?:quality(?:\s+is)?\s*(good|average|poor)|\b(good|average|poor)\s+quality\b)", low_a, re.I)
        qual_val = (m_qual.group(1) or m_qual.group(2)).lower() if m_qual else None
        if not (m_bed and m_wake):
            m_pair = re.search(r"(\d{1,2}(?::\d{2})?\s*(?:am|pm))\s*(?:to|-)\s*(\d{1,2}(?::\d{2})?\s*(?:am|pm))", low_a, re.I)
            if m_pair:
                bed = parse_time_hhmm(m_pair.group(1))
                wake = parse_time_hhmm(m_pair.group(2))
            else:
                bed = wake = None
        else:
            bed = parse_time_hhmm(m_bed.group(1))
            wake = parse_time_hhmm(m_wake.group(1))
        if bed and wake and qual_val:
            hrs = compute_sleep_hours(bed[0], wake[0])
            if hrs and 1 <= hrs <= 20:
                return {
                    "question_id": "q27",
                    "value": {"bed_time": bed[0], "wake_time": wake[0], "hours": hrs, "quality": qual_val},
                    "prompt": assistant_reply.strip(),
                }
    elif question_id == "q18":
        # Never store a 0 daily value when user mentioned a weekly non-zero count
        m_cups = re.search(r"cups?\s*(?:are|is|per\s+day)?\s*(\d+(?:\.\d+)?)", low_a, re.I)
        m_sug = re.search(r"sugar(?:\s+intake)?\s*(?:is|are)?\s*(none|low|moderate|high)", low_a, re.I)
        if m_cups and m_sug:
            c = float(m_cups.group(1))
            norm_buf = normalize_for_matching(" ".join(str(buffer_text or "").splitlines()))
            if c == 0 and re.search(r"\b[1-9]\d*\b.{0,80}\b(?:week|hafte)\b", norm_buf, re.I):
                return None
            return {
                "question_id": "q18",
                "value": {"caffeine_cups_per_day": round(c, 2), "sugar_intake": m_sug.group(1).lower()},
                "prompt": assistant_reply.strip(),
            }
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
    # without re-checking evidence against "बिल्कुल correct" / "yes".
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

    # 4. Per-question structural, enum, range & safety-clarity validation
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

    elif qid == "q06":
        raw_arr = val if isinstance(val, list) else (val.get("injuries") if isinstance(val, dict) else [])
        if isinstance(val, str) and val.strip() and not _EXPLICIT_NONE_RE.match(val.strip()):
            raw_arr = [val.strip()]
        injuries = []
        for item in (raw_arr or []):
            if isinstance(item, str) and item.strip() and not has_explicit_none(item) and not is_noise_or_unknown(item):
                injuries.append({"body_part": item.strip().lower(), "note": transcript_all or item.strip()})
            elif isinstance(item, dict):
                bp = str(item.get("body_part") or "").strip().lower()
                note = str(item.get("note") or bp).strip()
                if bp and not has_explicit_none(bp) and not is_noise_or_unknown(bp):
                    injuries.append({"body_part": bp, "note": note})
        explicit_none = has_explicit_none(combined_raw) and len(injuries) == 0
        if not explicit_none and len(injuries) == 0:
            return GuardResult(accepted=False, attempted_qid=qid, error=f"Injury answer unclear. Re-ask: {spec.reask_line}")
        if has_hesitation and not confirmed:
            rb = _build_safety_readback(qid, injuries)
            return GuardResult(accepted=False, needs_safety_confirm=True, confirmation_readback=rb, attempted_qid=qid, error=f"Unclear injury answer: read back and confirm '{rb}'")
        norm_val = injuries

    elif qid == "q07":
        obj = val if isinstance(val, dict) else {}
        all_no = bool(re.search(r"\b(no to both|neither|dono nahi|none for both|no restriction.*no (chest pain|dizziness|symptom)|no chest pain.*no doctor)\b", combined_raw, re.I)) or has_explicit_none(combined_raw)
        doc_rest = obj.get("doctor_restricted")
        if doc_rest is None and all_no:
            doc_rest = False
        syms = obj.get("symptoms")
        if syms is None and all_no:
            syms = []
        if not isinstance(doc_rest, bool) or not isinstance(syms, list):
            return GuardResult(accepted=False, attempted_qid=qid, error=f"Need both doctor restriction and chest-pain/dizziness answer. Re-ask: {spec.reask_line}")
        clean_syms = [str(s).strip().lower() for s in syms if str(s).strip() and not _EXPLICIT_NONE_RE.match(str(s).strip())]
        if (has_hesitation or doc_rest or len(clean_syms) > 0) and not confirmed:
            rb = _build_safety_readback(qid, {"doctor_restricted": doc_rest, "symptoms": clean_syms})
            if has_hesitation:
                return GuardResult(accepted=False, needs_safety_confirm=True, confirmation_readback=rb, attempted_qid=qid, error=f"Unclear exercise safety answer: confirm '{rb}'")
        norm_val = {"doctor_restricted": doc_rest, "symptoms": clean_syms, "note": str(obj.get("note") or ("none" if not doc_rest and not clean_syms else combined_raw))}

    elif qid == "q09":
        obj = val if isinstance(val, dict) else {}
        has_val = obj.get("has")
        if has_val is None and "had_surgery" in obj:
            has_val = obj.get("had_surgery")
        if has_val is None and isinstance(obj.get("recent_surgery"), bool):
            has_val = obj.get("recent_surgery")
        if has_val is None and has_explicit_none(combined_raw):
            has_val = False
        if not isinstance(has_val, bool):
            return GuardResult(accepted=False, attempted_qid=qid, error=f"Need yes/no on recent surgery. Re-ask: {spec.reask_line}")
        if has_val:
            what = str(obj.get("what") or "").strip()
            when = str(obj.get("when") or "").strip()
            if not what or not when:
                return GuardResult(accepted=False, attempted_qid=qid, error="Need both what the surgery/illness was and roughly when it occurred.")
            norm_val = {"has": True, "what": what, "when": when}
        else:
            norm_val = {"has": False}
        if has_hesitation and not confirmed:
            rb = _build_safety_readback(qid, norm_val)
            return GuardResult(accepted=False, needs_safety_confirm=True, confirmation_readback=rb, attempted_qid=qid, error=f"Unclear surgery history: confirm '{rb}'")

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

    elif qid == "q13":
        items = (
            val
            if isinstance(val, list)
            else (
                val.get("food_exclusions") or val.get("exclusions") or val.get("dislikes") or val.get("foods") or val.get("value")
                if isinstance(val, dict)
                else ([] if has_explicit_none(combined_raw) else [x.strip() for x in re.split(r",|\band\b", str(val)) if x.strip()] if isinstance(val, str) and val.strip() else [])
            )
        )
        cleaned = [str(x).strip().lower() for x in (items or []) if str(x).strip() and not _EXPLICIT_NONE_RE.match(str(x).strip()) and not is_noise_or_unknown(str(x).strip())]
        if not cleaned and not has_explicit_none(combined_raw):
            return GuardResult(accepted=False, attempted_qid=qid, error=f"Food dislikes unclear. Re-ask: {spec.reask_line}")
        norm_val = cleaned

    elif qid == "q14":
        raw_arr = (
            val
            if isinstance(val, list)
            else (
                val.get("food_source") or val.get("source") or val.get("sources") or val.get("value")
                if isinstance(val, dict)
                else ([val] if isinstance(val, str) else [])
            )
        )
        if isinstance(raw_arr, str):
            raw_arr = [raw_arr]
        allowed = {"self", "family", "mess_tiffin", "outside", "other"}
        mapped: List[str] = []
        for s in raw_arr or []:
            ls = str(s).strip().lower()
            if any(k in ls for k in ("self", "myself", "i cook", "khud")):
                mapped.append("self")
            elif any(k in ls for k in ("family", "mom", "mother", "parent", "wife", "ghar", "mummy")):
                mapped.append("family")
            elif any(k in ls for k in ("mess", "tiffin", "pg", "hostel")):
                mapped.append("mess_tiffin")
            elif any(k in ls for k in ("outside", "order", "swiggy", "zomato", "restaurant")):
                mapped.append("outside")
            elif ls in allowed:
                mapped.append(ls)
        deduped = list(dict.fromkeys(mapped))
        if not deduped:
            return GuardResult(accepted=False, attempted_qid=qid, error=f"Invalid food_source. Re-ask: {spec.reask_line}")
        norm_val = deduped

    elif qid == "q16":
        if isinstance(val, list):
            raw_arr = val
        elif isinstance(val, dict):
            if isinstance(val.get("meal_timings"), list):
                raw_arr = val["meal_timings"]
            elif isinstance(val.get("timings"), list):
                raw_arr = val["timings"]
            elif isinstance(val.get("meals"), list):
                raw_arr = val["meals"]
            else:
                raw_arr = []
                for k in ("breakfast", "lunch", "dinner", "snack", "snacks"):
                    if k in val and val[k] is not None:
                        tv = str(val[k]).strip()
                        raw_arr.append({"meal": k, "time": "" if tv.lower() in ("skip", "skipped", "none", "no") else tv, "skipped": tv.lower() in ("skip", "skipped", "none", "no")})
        else:
            raw_arr = []
        meals = []
        for m in raw_arr or []:
            if not isinstance(m, dict):
                continue
            name = str(m.get("meal") or "").strip().lower()
            skipped = bool(m.get("skipped", False))
            t_raw = str(m.get("time") or "").strip()
            if not name:
                continue
            if skipped:
                meals.append({"meal": name, "time": "", "skipped": True})
            else:
                pt = parse_time_hhmm(t_raw)
                if not pt and not re.match(r"^(morning|noon|afternoon|evening|night)", t_raw, re.I):
                    continue
                meals.append({"meal": name, "time": pt[0] if pt else t_raw, "skipped": False})
        if not any(not m["skipped"] for m in meals):
            return GuardResult(accepted=False, attempted_qid=qid, error=f"Need >=1 active meal timing. Re-ask: {spec.reask_line}")
        norm_val = meals

    elif qid == "q18":
        merged_obj = {**(partial_value or {}), **(val if isinstance(val, dict) else {})}
        period = str(merged_obj.get("caffeine_period") or merged_obj.get("period") or "").strip().lower()
        weekly_cups = merged_obj.get("caffeine_cups_per_week")
        cups = merged_obj.get("caffeine_cups_per_day")
        if cups is None:
            for alt_k in ("cups", "chai_cups", "tea_coffee_cups", "caffeine", "daily_cups"):
                if merged_obj.get(alt_k) is not None:
                    cups = merged_obj.get(alt_k)
                    break
        if isinstance(weekly_cups, str) and re.match(r"^\d+(?:\.\d+)?$", weekly_cups.strip()):
            weekly_cups = float(weekly_cups.strip())
        if isinstance(cups, str) and re.match(r"^\d+(?:\.\d+)?$", cups.strip()):
            cups = float(cups.strip())

        # Check spoken weekly pattern in buffer (e.g. "2 mug of coffee in a week" or "around two... in a week")
        norm_combined = normalize_for_matching(" ".join(buf_list) or combined_raw)
        spoken_weekly_m = re.search(
            r"\b(\d+(?:\.\d+)?)\s*(?:cups?|mugs?|chay|tea|coffee)?\b.{0,80}\b(?:in a week|per week|weekly|a week|week|hafte)\b",
            norm_combined,
            re.I,
        )
        spoken_daily = bool(re.search(r"\b(?:per day|daily|every day|each day|a day|roz)\b", norm_combined, re.I))

        explicit_zero_in_val = (
            isinstance(val, dict)
            and val.get("caffeine_cups_per_day") in (0, 0.0, "0")
            and not str(val.get("caffeine_period") or "").lower().startswith("week")
            and val.get("caffeine_cups_per_week") is None
        )
        if explicit_zero_in_val and spoken_weekly_m and float(spoken_weekly_m.group(1)) > 0 and not spoken_daily:
            return GuardResult(
                accepted=False,
                attempted_qid=qid,
                partial_value=extract_partial_fields("q18", combined_raw, partial_value),
                is_partial=True,
                error="Never convert a weekly figure into 0 daily cups. Ask: is that per day or per week, or pass caffeine_period='week' and caffeine_cups_per_week!",
            )

        if period == "week" or weekly_cups is not None:
            wk = weekly_cups if weekly_cups is not None else cups
            if not isinstance(wk, (int, float)) or isinstance(wk, bool) or wk < 0 or wk > 105:
                return GuardResult(accepted=False, attempted_qid=qid, error="Weekly cups must be between 0 and 105.")
            if wk > 0:
                cups = max(0.1, round(float(wk) / 7.0, 2))
                weekly_cups = wk
                period = "week"
            else:
                cups = 0.0
        elif spoken_weekly_m and not spoken_daily:
            wk = float(spoken_weekly_m.group(1))
            if cups == 0 and wk > 0:
                return GuardResult(
                    accepted=False,
                    attempted_qid=qid,
                    partial_value=extract_partial_fields("q18", combined_raw, partial_value),
                    is_partial=True,
                    error="Never convert a weekly figure into 0 daily cups. Ask: is that per day or per week, or pass caffeine_period='week' and caffeine_cups_per_week!",
                )
            if wk > 0 and (cups is None or cups == wk):
                cups = max(0.1, round(wk / 7.0, 2))
                weekly_cups = wk
                period = "week"
        elif isinstance(cups, (int, float)) and cups > 0 and not period and not spoken_daily:
            # Bare positive count like "around 2" without mentioning day/week when ambiguous
            if re.search(r"\b(?:around|about|like|usually)\b", combined_raw, re.I) and not re.search(r"\b(?:day|daily|roz|week|weekly|hafte)\b", combined_raw, re.I):
                p_out = dict(partial_value or {})
                p_out["pending_cups_raw"] = float(cups)
                return GuardResult(
                    accepted=False,
                    attempted_qid=qid,
                    is_partial=True,
                    partial_value=p_out,
                    error="Missing frequency for tea/coffee cups: ask specifically 'Is that per day or per week?'",
                )

        sugar = str(merged_obj.get("sugar_intake") or merged_obj.get("sugar") or merged_obj.get("sugar_level") or "").strip().lower()
        p_upd: Dict[str, Any] = dict(partial_value or {})
        valid_cups = isinstance(cups, (int, float)) and not isinstance(cups, bool) and 0 <= float(cups) <= 15
        if valid_cups:
            p_upd["caffeine_cups_per_day"] = round(float(cups), 2) if (0 < float(cups) < 1) else round(float(cups), 1)
            if period == "week" and weekly_cups is not None:
                p_upd["caffeine_period"] = "week"
                p_upd["caffeine_cups_per_week"] = weekly_cups
        if sugar in ("none", "low", "moderate", "high"):
            p_upd["sugar_intake"] = sugar

        if not valid_cups:
            return GuardResult(
                accepted=False,
                attempted_qid=qid,
                is_partial=(sugar in ("none", "low", "moderate", "high")),
                partial_value=p_upd if p_upd else None,
                error="Missing valid tea/coffee cups (0 to 15 per day, or specify per week). Ask for cups per day or per week.",
            )
        if sugar not in ("none", "low", "moderate", "high"):
            return GuardResult(
                accepted=False,
                attempted_qid=qid,
                is_partial=True,
                partial_value=p_upd,
                error="Missing sugar_intake: ask ONLY whether sugar intake is none, low, moderate, or high.",
            )
        norm_val = {
            "caffeine_cups_per_day": p_upd["caffeine_cups_per_day"],
            "sugar_intake": sugar,
        }
        if period == "week" and weekly_cups is not None:
            norm_val["caffeine_period"] = "week"
            norm_val["caffeine_cups_per_week"] = weekly_cups

    elif qid == "q19":
        obj = val if isinstance(val, dict) else {}
        no_lim = bool(obj.get("no_limit")) or bool(re.search(r"\b(no limit|no budget limit|unlimited|koi limit nahi)\b", combined_raw, re.I))
        if no_lim:
            norm_val = {"no_limit": True}
        else:
            amt = obj.get("amount_inr") or obj.get("amount") or obj.get("budget") or obj.get("rupees")
            per = str(obj.get("period") or obj.get("frequency") or "").strip().lower()
            if isinstance(amt, str) and re.match(r"^\d+(?:\.\d+)?$", amt.strip()):
                amt = float(amt.strip())
            if (amt is None or not per) and combined_raw:
                m_b = re.search(r"(\d[\d,]*)\s*(?:rs|inr|rupees)?\s*(?:/|per|a)?\s*(day|week|month|daily|weekly|monthly)", combined_raw, re.I)
                if m_b:
                    amt = amt or float(m_b.group(1).replace(",", ""))
                    per = per or {"daily": "day", "weekly": "week", "monthly": "month"}.get(m_b.group(2).lower(), m_b.group(2).lower())
            if not isinstance(amt, (int, float)) or isinstance(amt, bool) or amt <= 0 or amt > 1000000 or per not in ("day", "week", "month"):
                return GuardResult(accepted=False, attempted_qid=qid, error=f"Need valid INR amount and day/week/month (or no limit). Re-ask: {spec.reask_line}")
            norm_val = {"no_limit": False, "amount_inr": int(round(amt)), "period": per}

    elif qid == "q21":
        if re.search(r"\b\d\s*(?:to|-|or)\s*\d\b", combined_raw, re.I):
            return GuardResult(accepted=False, attempted_qid=qid, error=f"Need one exact integer (1 to 7), not a range. Re-ask: {spec.reask_line}")
        days_raw = val if isinstance(val, (int, float)) and not isinstance(val, bool) else (val.get("workout_days_per_week") or val.get("days") or val.get("days_per_week") or val.get("value") if isinstance(val, dict) else None)
        if not isinstance(days_raw, (int, float)) or isinstance(days_raw, bool) or int(days_raw) != days_raw or not (1 <= int(days_raw) <= 7):
            return GuardResult(accepted=False, attempted_qid=qid, error=f"Workout days must be an integer between 1 and 7. Re-ask: {spec.reask_line}")
        norm_val = int(days_raw)

    elif qid == "q23":
        merged_obj = {**(partial_value or {}), **(val if isinstance(val, dict) else {})}
        raw_eq, mentions_gym = _normalize_q23_equipment_field(merged_obj.get("equipment"), combined_raw)
        sp = str(merged_obj.get("space") or "").strip().lower()
        if sp not in ("small", "medium", "large"):
            m_sp = re.search(r"\b(small|medium|large)\b", combined_raw, re.I)
            sp = m_sp.group(1).lower() if m_sp else ("large" if mentions_gym else "")

        p_upd: Dict[str, Any] = dict(partial_value or {})
        if raw_eq is not None:
            p_upd["equipment"] = raw_eq
        if sp in ("small", "medium", "large"):
            p_upd["space"] = sp

        if raw_eq is None and sp not in ("small", "medium", "large"):
            return GuardResult(
                accepted=False,
                attempted_qid=qid,
                error="Missing both equipment (say 'none' or name gear) and workout space (small, medium, or large).",
            )
        if raw_eq is None:
            return GuardResult(
                accepted=False,
                attempted_qid=qid,
                is_partial=True,
                partial_value=p_upd,
                error=f"Got space='{sp}'. Missing equipment: ask ONLY what workout equipment they have (or 'no equipment').",
            )
        if sp not in ("small", "medium", "large"):
            return GuardResult(
                accepted=False,
                attempted_qid=qid,
                is_partial=True,
                partial_value=p_upd,
                error="Got equipment. Missing space: ask ONLY if workout space is small, medium, or large.",
            )
        norm_val = {"equipment": raw_eq, "space": sp}

    elif qid == "q24":
        raw_arr = val if isinstance(val, list) else (val.get("workout_preference") if isinstance(val, dict) else ([val] if isinstance(val, str) else []))
        allowed = {"yoga", "strength", "cardio", "mixed"}
        mapped = []
        for s in raw_arr or []:
            ls = str(s).strip().lower()
            if "yoga" in ls or "stretch" in ls:
                mapped.append("yoga")
            elif "strength" in ls or "weight" in ls or "muscle" in ls:
                mapped.append("strength")
            elif "cardio" in ls or "walk" in ls or "run" in ls or "hiit" in ls:
                mapped.append("cardio")
            elif "mix" in ls:
                mapped.append("mixed")
            elif ls in allowed:
                mapped.append(ls)
        deduped = list(dict.fromkeys(mapped))
        if not deduped:
            return GuardResult(accepted=False, attempted_qid=qid, error=f"Pick yoga, strength, cardio, or mixed. Re-ask: {spec.reask_line}")
        norm_val = deduped

    elif qid == "q25":
        obj = val if isinstance(val, dict) else ({"slot": val} if isinstance(val, str) else {})
        slot = str(obj.get("slot") or "").strip().lower()
        if slot not in ("morning", "afternoon", "evening", "night", "flexible"):
            return GuardResult(accepted=False, attempted_qid=qid, error=f"Pick morning, afternoon, evening, night, or flexible. Re-ask: {spec.reask_line}")
        norm_val = {"slot": slot}
        if obj.get("time_hhmm"):
            pt = parse_time_hhmm(str(obj["time_hhmm"]))
            if pt:
                norm_val["time_hhmm"] = pt[0]

    elif qid == "q27":
        merged_obj = {**(partial_value or {}), **(val if isinstance(val, dict) else {})}
        bed = parse_time_hhmm(str(merged_obj.get("bed_time") or ""))
        wake = parse_time_hhmm(str(merged_obj.get("wake_time") or ""))
        qual = str(merged_obj.get("quality") or "").strip().lower()
        p_upd: Dict[str, Any] = dict(partial_value or {})
        if bed and wake:
            hrs_p = compute_sleep_hours(bed[0], wake[0])
            if hrs_p and 1 <= hrs_p <= 20:
                p_upd["bed_time"], p_upd["wake_time"], p_upd["hours"] = bed[0], wake[0], hrs_p
        if qual in ("good", "average", "poor"):
            p_upd["quality"] = qual

        if not bed or not wake:
            return GuardResult(
                accepted=False,
                attempted_qid=qid,
                is_partial=(qual in ("good", "average", "poor")),
                partial_value=p_upd if p_upd else None,
                error="Missing bed_time or wake_time (e.g. 11 PM to 7 AM). Ask for exact sleep and wake times.",
            )
        hrs = compute_sleep_hours(bed[0], wake[0])
        if hrs is None or hrs < 1 or hrs > 20:
            return GuardResult(accepted=False, attempted_qid=qid, error="Computed sleep hours look unrealistic. Re-ask bed and wake times.")
        if qual not in ("good", "average", "poor"):
            return GuardResult(
                accepted=False,
                attempted_qid=qid,
                is_partial=True,
                partial_value=p_upd,
                error="Got bed and wake times. Missing sleep quality: ask ONLY if sleep quality is good, average, or poor.",
            )
        norm_val = {"bed_time": bed[0], "wake_time": wake[0], "hours": hrs, "quality": qual}

    elif qid == "q28":
        obj = val if isinstance(val, dict) else ({"category": val} if isinstance(val, str) else {})
        cat = str(obj.get("category") or "").strip().lower()
        desc = str(obj.get("description") or "").strip()
        if cat not in ("desk", "field", "student", "homemaker", "physical_labour", "other"):
            return GuardResult(accepted=False, attempted_qid=qid, error=f"Pick desk, field, student, homemaker, physical_labour, or other. Re-ask: {spec.reask_line}")
        if cat == "other" and len(desc) < 3:
            return GuardResult(accepted=False, attempted_qid=qid, error="Please briefly describe your typical daytime work.")
        norm_val = {"category": cat, **({"description": desc} if desc else {})}

    elif qid == "q30":
        obj = val if isinstance(val, dict) else {}
        all_none = has_explicit_none(combined_raw)
        allowed = {"none", "occasional", "regular"}
        sm = str(obj.get("smoking") or ("none" if all_none else "")).strip().lower()
        al = str(obj.get("alcohol") or ("none" if all_none else "")).strip().lower()
        tb = str(obj.get("tobacco") or ("none" if all_none else "")).strip().lower()
        if sm not in allowed or al not in allowed or tb not in allowed:
            return GuardResult(accepted=False, attempted_qid=qid, error=f"Need none, occasional, or regular for all three (smoking, alcohol, tobacco). Re-ask: {spec.reask_line}")
        norm_val = {"smoking": sm, "alcohol": al, "tobacco": tb}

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
    """Return (current_question, next_question) from the question list without dumping all 19."""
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
        lines.append("ALL 19 QUESTIONS ANSWERED: Thank the user warmly and call end_call.")

    if next_q:
        nxt_prompt = next_q.short_prompt if is_en else next_q.short_prompt_hi
        lines.append(f"NEXT QUESTION [{next_q.id}] (ask ONLY when [{current_q.id if current_q else ''}] is validly answered): \"{nxt_prompt}\"")
    elif current_q:
        lines.append("NEXT AFTER THIS: Onboarding is 100% done — thank user warmly.")

    lines.append(
        "Single-pass rules: "
        "(1) VALID clear answer (or partial completion): call submit_answer(question_id, value_json, evidence) with exact user words in evidence, then say a brief ack + NEXT QUESTION. "
        "(2) READ-BACK ONLY IF UNCLEAR OR SAFETY: do NOT verbally confirm clear answers like '2 AM to 9:30 AM average' or '2 cups daily low sugar' — submit directly! "
        "(3) If tea/coffee count is ambiguous (e.g. 'around 2'), ask ONLY 'is that per day or per week?'; never turn weekly counts into 0 daily. "
        "(4) UNCLEAR/NOISE/UNREALISTIC (e.g. age 500, 5 kg adult, 'hmm'): do NOT call submit_answer; re-ask CURRENT QUESTION simply. "
        "(5) LANGUAGE SWITCH or USER QUESTION: switch/answer in 1 short sentence then re-ask CURRENT QUESTION."
    )
    return "\n".join(lines)
