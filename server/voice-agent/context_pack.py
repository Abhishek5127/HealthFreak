"""
HealthFreak Voice AI Coach - Compact Context Pack Schema & Builder
Maintains an ultra-compact context pack (<1,000 tokens) rendered into agent instructions.
"""
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field, model_validator

class ProfileEssential(BaseModel):
    first_name: str = "Friend"
    language: str = "hinglish"
    goal: str = "Healthy lifestyle & wellness"
    tz: str = "Asia/Kolkata"
    preferred_call_time: str = "10:00"
    diet_type: Optional[str] = None

class DayMetrics(BaseModel):
    steps: int = 0
    step_goal: int = 10000
    calories_in: int = 0
    calorie_target: int = 2000
    protein_g: int = 0
    water_ml: int = 0
    sleep_hours: Optional[float] = None

class SevenDaySummary(BaseModel):
    avg_steps: int = 0
    steps_goal_hit_count: int = 0
    avg_calories: int = 0
    avg_protein_g: int = 0
    adherence_rate_pct: int = 0
    avg_sleep_hours: Optional[float] = None
    sleep_nights_logged: int = 0

class ActivePlan(BaseModel):
    title: str
    today_workout: str
    seven_day_completion_count: int = 0

class OpenIssue(BaseModel):
    id: str
    title: str
    category: str = "other"
    severity: Optional[str] = "mild"
    last_mentioned: str = "recently"
    follow_up_question: Optional[str] = None

class LastCall(BaseModel):
    topics_covered: List[str] = Field(default_factory=list)
    commitments: List[str] = Field(default_factory=list)
    date: Optional[str] = None

class NextCall(BaseModel):
    scheduled_for: str
    channel: str = "app"
    reason: Optional[str] = None

class ContextPack(BaseModel):
    profile: ProfileEssential = Field(default_factory=ProfileEssential)
    today: DayMetrics = Field(default_factory=DayMetrics)
    yesterday: Optional[DayMetrics] = None
    seven_day_summary: Optional[SevenDaySummary] = None
    active_plan: Optional[ActivePlan] = None
    open_issues: List[OpenIssue] = Field(default_factory=list)
    last_call: Optional[LastCall] = None
    next_call: Optional[NextCall] = None
    health_profile: Optional[Dict[str, Any]] = None
    recent_sleep: List[Dict[str, Any]] = Field(default_factory=list)

    @model_validator(mode='before')
    @classmethod
    def _flatten_metrics(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if "metrics" in data and isinstance(data["metrics"], dict):
                m = data["metrics"]
                if "today" in m and "today" not in data:
                    data["today"] = m["today"]
                if "yesterday" in m and "yesterday" not in data:
                    data["yesterday"] = m["yesterday"]
                if "seven_day_summary" in m and "seven_day_summary" not in data:
                    data["seven_day_summary"] = m["seven_day_summary"]
                if "recent_sleep" in m and "recent_sleep" not in data:
                    data["recent_sleep"] = m["recent_sleep"]
        return data

    def render_prompt_text(self) -> str:
        lines = ["[USER CONTEXT PACK]"]
        diet = self.profile.diet_type or (self.health_profile or {}).get("diet_type")
        lines.append(
            f"User: (name omitted) | Language: {self.profile.language} | "
            f"Timezone: {self.profile.tz} | Goal: {self.profile.goal} | Preferred Call: {self.profile.preferred_call_time}"
            + (f" | Diet: {diet}" if diet else "")
        )
        lines.append("Daily Health & Activity:")
        sleep_today = f" | {self.today.sleep_hours}h sleep" if self.today.sleep_hours else ""
        lines.append(
            f"- Today: {self.today.steps:,} / {self.today.step_goal:,} steps | "
            f"{self.today.calories_in} kcal (target {self.today.calorie_target}) | "
            f"{self.today.protein_g}g protein | {self.today.water_ml} ml water{sleep_today}."
        )
        if self.yesterday:
            lines.append(
                f"- Yesterday: {self.yesterday.steps:,} steps | "
                f"{self.yesterday.calories_in} kcal | {self.yesterday.protein_g}g protein."
            )
        if self.seven_day_summary and (self.seven_day_summary.avg_steps > 0 or self.seven_day_summary.sleep_nights_logged > 0):
            sleep_7d = (
                f" | Avg sleep {self.seven_day_summary.avg_sleep_hours}h ({self.seven_day_summary.sleep_nights_logged} nights)"
                if self.seven_day_summary.avg_sleep_hours
                else ""
            )
            lines.append(
                f"- 7-Day Trend: Avg {self.seven_day_summary.avg_steps:,} steps/day "
                f"({self.seven_day_summary.steps_goal_hit_count}/7 hit goal) | "
                f"Nutrition adherence {self.seven_day_summary.adherence_rate_pct}%{sleep_7d}."
            )
        if self.recent_sleep:
            nights_txt = "; ".join(
                f"{s.get('date')}: {s.get('duration_hours')}h" + (f" (bed {s.get('bed_time')})" if s.get('bed_time') else "")
                for s in self.recent_sleep[:5]
                if s.get("duration_hours")
            )
            if nights_txt:
                lines.append(f"- Recent Sleep Nights: {nights_txt}")

        if self.active_plan:
            lines.append(
                f'Active Plan: "{self.active_plan.title}" | Today: {self.active_plan.today_workout} | '
                f"Completed {self.active_plan.seven_day_completion_count} sessions this week."
            )
        else:
            lines.append("Active Plan: none. Offer to build one when relevant.")

        if self.open_issues:
            lines.append("Open Issues (Priority Order):")
            for idx, issue in enumerate(self.open_issues[:3], 1):
                opener = f' -> Opener Question: "{issue.follow_up_question}"' if issue.follow_up_question else ""
                lines.append(
                    f"{idx}. [id:{issue.id[:8]}] [{issue.category.upper()}] {issue.title} "
                    f"({issue.severity or 'mild'}, reported {issue.last_mentioned}){opener}"
                )

        if self.last_call:
            lines.append("Last Call:")
            if self.last_call.topics_covered:
                lines.append(f"- Topics Discussed: {', '.join(self.last_call.topics_covered)}")
            if self.last_call.commitments:
                lines.append(f"- User Commitments: {'; '.join(self.last_call.commitments)}")

        if self.next_call:
            lines.append(
                f"Next Call: {self.next_call.scheduled_for} via {self.next_call.channel.upper()}"
                + (f" ({self.next_call.reason})" if self.next_call.reason else "")
            )

        if self.health_profile:
            hp = self.health_profile
            allergies = hp.get("allergies") or []
            intolerances = hp.get("intolerances") or []
            conditions = hp.get("medical_conditions") or []
            clearance = bool(hp.get("exercise_clearance_required") and not hp.get("clearance_confirmed_at"))
            lines.append("Committed Health Profile Constraints:")
            if hp.get("goal_detail"):
                lines.append(f"- Goal detail: {hp.get('goal_detail')}")
            if hp.get("target_timeline"):
                lines.append(f"- Target timeline: {hp.get('target_timeline')}")
            if conditions:
                lines.append(f"- Medical conditions: {', '.join(conditions)}")
            if allergies:
                lines.append(f"- Allergies (NEVER suggest): {', '.join(allergies)}")
            if intolerances:
                lines.append(f"- Intolerances (AVOID): {', '.join(intolerances)}")
            if clearance:
                lines.append("- CRITICAL SAFETY GATE: exercise_clearance_required=true (WITHHOLD ALL WORKOUTS until doctor clearance confirmed).")

        return "\n".join(lines)

    def estimate_tokens(self) -> int:
        # 1 token ~ 3.8 characters in Indian Hinglish / English mixed strings
        return int(len(self.render_prompt_text()) / 3.8)

@dataclass
class CoachState:
    user_id: Optional[str] = None
    call_id: Optional[str] = None
    purpose: str = "checkin"
    call_mode: str = "normal"
    onboarding_state: Optional[Dict[str, Any]] = None
    scheduled_call_id: Optional[str] = None
    context_pack: Optional[ContextPack] = None
    issues_touched: List[str] = field(default_factory=list)
    commitments: List[str] = field(default_factory=list)
    language: str = "hi-IN"
    is_anonymous: bool = False
    room: Any = None
    last_safety_validated_ts: float = 0.0
    last_tool_ms: float = 0.0
    latest_user_transcript: str = ""
    user_turn_buffer: List[str] = field(default_factory=list)
    onboarding_runtime: Any = None
    save_queue: Any = None
    tts: Any = None
    stop_reason: str = "completed"
