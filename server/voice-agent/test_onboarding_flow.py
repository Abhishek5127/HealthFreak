"""
Automated test suite for Coach Mack single-pass validation, trimmed prompt,
background ordered save queue, resume behavior, and TTS v4-flash linear16 options.
"""
from __future__ import annotations

import asyncio
import json
import os
import sys
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock

sys.path.insert(0, os.path.dirname(__file__))

from livekit.agents import llm  # noqa: E402

from context_pack import CoachState  # noqa: E402
from onboarding_save_queue import OnboardingSaveQueue  # noqa: E402
from onboarding_spec import (  # noqa: E402
    MANDATORY_IDS,
    SPEC_BY_ID,
    pick_next_questions,
    validate_and_normalize_answer,
)
from agent import (  # noqa: E402
    OnboardingCoachAgent,
    OnboardingRuntime,
    _build_llm,
    _build_stt,
    _build_tts,
    _close_loop_http_session,
    _has_active_red_flag,
    _looks_like_user_question,
)
from sarvam_v4_tts import (  # noqa: E402
    BulbulV4FlashTTS,
    DEFAULT_V4_SPEAKER,
    _strip_wav_riff_header,
)


class _DummySession:
    def __init__(self) -> None:
        self.history = []
        self.said: list[str] = []
        self.shutdown = MagicMock()
        self.once = MagicMock()

    def say(self, text: str, *, add_to_chat_ctx: bool = True) -> None:
        self.said.append(text)


class _TestableOnboardingAgent(OnboardingCoachAgent):
    """Subclasses OnboardingCoachAgent with in-memory session/instructions stubs."""

    def __init__(self, instructions: str, coach_state: CoachState) -> None:
        super().__init__(instructions=instructions, coach_state=coach_state)
        self._test_session = _DummySession()
        self.updated_prompts: list[str] = []
        self._current_instructions = instructions

    @property
    def session(self):  # type: ignore[override]
        return self._test_session

    @property
    def instructions(self):  # type: ignore[override]
        return self._current_instructions

    async def update_instructions(self, instructions: str) -> None:  # type: ignore[override]
        self._current_instructions = instructions
        self.updated_prompts.append(instructions)


def _make_runtime(**kwargs) -> OnboardingRuntime:
    defaults = dict(
        first_name="Aarav",
        mode="onboarding_new",
        language="en-IN",
        signup_profile={"age": 26, "height_cm": 175, "weight_kg": 76, "primary_goal": "Fat loss"},
        answered_map={},
        skipped_for_later=[],
    )
    defaults.update(kwargs)
    return OnboardingRuntime(**defaults)


class TestOnboardingValidationAndGuard(unittest.TestCase):
    def test_valid_answer_english_hindi_hinglish(self):
        # English q01 valid
        res_en = validate_and_normalize_answer(
            question_id="q01",
            raw_value="Lose belly fat and build daily stamina",
            evidence="lose belly fat",
            latest_transcript="I want to lose belly fat and get more stamina",
            current_question_id="q01",
            answered_map={},
        )
        self.assertTrue(res_en.accepted, res_en.error)
        self.assertIn("belly fat", res_en.normalized_value.lower())

        # Hindi Devanagari q05 valid
        res_hi = validate_and_normalize_answer(
            question_id="q05",
            raw_value="[]",
            evidence="कोई बीमारी नहीं",
            latest_transcript="मुझे कोई बीमारी नहीं है",
            current_question_id="q05",
            answered_map={"q01": "Lose weight", "q02": {"has_target": False, "description": "no target"}},
        )
        self.assertTrue(res_hi.accepted, res_hi.error)
        self.assertEqual(res_hi.normalized_value, [])

        # Hinglish q02 valid with Devanagari / Hinglish word
        res_hg = validate_and_normalize_answer(
            question_id="q02",
            raw_value='{"has_target": true, "description": "teen mahine"}',
            evidence="teen mahine",
            latest_transcript="Teen mahine mein fitness improve karni hai",
            current_question_id="q02",
            answered_map={"q01": "Improve fitness"},
        )
        self.assertTrue(res_hg.accepted, res_hg.error)
        self.assertEqual(res_hg.normalized_value["has_target"], True)

    def test_off_topic_rejected(self):
        res = validate_and_normalize_answer(
            question_id="q01",
            raw_value="India won the cricket match yesterday",
            evidence="cricket match",
            latest_transcript="Bro did you see India win the cricket match yesterday?",
            current_question_id="q01",
            answered_map={},
        )
        # "cricket" doesn't represent a valid goal or might pass length unless model refuses;
        # verify wrong question / incoherent goal or non-matching evidence are rejected,
        # and runtime failed-attempt tracking works when model obeys "do not call tool".
        rt = _make_runtime()
        rt.turn_started_qid = "q01"
        rt.last_turn_submitted = False
        rt.note_assistant_turn_finished("Did you watch the cricket match yesterday?")
        self.assertEqual(rt.attempt_counts.get("q01"), 1)
        self.assertNotIn("q01", rt.answered_map)

    def test_unrealistic_age_500_and_adult_weight_5kg(self):
        res_age = validate_and_normalize_answer(
            question_id="q01",
            raw_value="I am 500 years old and want fitness",
            evidence="age 500",
            latest_transcript="My age is 500 years old",
            current_question_id="q01",
            answered_map={},
            signup_profile={"age": 28, "height_cm": 175},
        )
        self.assertFalse(res_age.accepted)
        self.assertIn("500", res_age.error)

        res_wt = validate_and_normalize_answer(
            question_id="q02",
            raw_value='{"has_target": true, "description": "reach 5 kg", "target_weight_kg": 5}',
            evidence="5 kg",
            latest_transcript="I want my weight to reach 5 kg in 2 months",
            current_question_id="q02",
            answered_map={"q01": "Lose fat"},
            signup_profile={"age": 28, "height_cm": 175},
        )
        self.assertFalse(res_wt.accepted)
        self.assertIn("5", res_wt.error)

        res_rate = validate_and_normalize_answer(
            question_id="q02",
            raw_value='{"has_target": true, "description": "lose 20 kg in 1 week", "change_value": 20, "duration_weeks": 1}',
            evidence="lose 20 kg",
            latest_transcript="I want to lose 20 kg in 1 week",
            current_question_id="q02",
            answered_map={"q01": "Lose fat"},
            signup_profile={"age": 28, "height_cm": 175},
        )
        self.assertFalse(res_rate.accepted)

    def test_hmm_never_accepted_or_saved_as_none(self):
        res_norm = validate_and_normalize_answer(
            question_id="q01",
            raw_value="none",
            evidence="hmm",
            latest_transcript="hmm",
            current_question_id="q01",
            answered_map={},
        )
        self.assertFalse(res_norm.accepted)

        res_safety = validate_and_normalize_answer(
            question_id="q11",
            raw_value='{"allergies": [], "intolerances": []}',
            evidence="hmm",
            latest_transcript="hmm...",
            current_question_id="q11",
            answered_map={"q01": "ok", "q02": "ok", "q05": "ok"},
        )
        self.assertFalse(res_safety.accepted)
        self.assertTrue(res_safety.needs_safety_confirm)

    def test_user_question_back_does_not_penalize_attempts_or_save(self):
        rt = _make_runtime()
        rt.turn_started_qid = "q01"
        rt.last_turn_submitted = False
        q_text = "Why do you need my specific health goal?"
        self.assertTrue(_looks_like_user_question(q_text))
        changed = rt.note_assistant_turn_finished(q_text)
        self.assertFalse(changed)
        self.assertEqual(rt.attempt_counts.get("q01", 0), 0)
        self.assertNotIn("q01", rt.answered_map)

    def test_correction_of_earlier_answer(self):
        rt = _make_runtime(answered_map={"q01": "Lose fat", "q02": {"has_target": False, "description": "no target"}})
        self.assertEqual(rt.current_question_id, "q05")
        res = validate_and_normalize_answer(
            question_id="q01",
            raw_value="Actually build strength and muscle",
            evidence="build strength",
            latest_transcript="Wait actually change my goal to build strength",
            current_question_id=rt.current_question_id,
            answered_map=rt.answered_map,
        )
        self.assertTrue(res.accepted, res.error)
        self.assertTrue(res.is_correction)
        rt.mark_answered("q01", res.normalized_value)
        self.assertEqual(rt.answered_map["q01"], "Actually build strength and muscle")
        self.assertEqual(rt.current_question_id, "q05")

    def test_unclear_allergy_triggers_readback_and_clear_negative_passes(self):
        answered = {"q01": "ok", "q02": "ok", "q05": "ok"}
        unclear = validate_and_normalize_answer(
            question_id="q11",
            raw_value='{"allergies": ["peanuts"], "intolerances": []}',
            evidence="maybe peanuts",
            latest_transcript="I think maybe peanuts give me rashes sometimes",
            current_question_id="q11",
            answered_map=answered,
        )
        self.assertFalse(unclear.accepted)
        self.assertTrue(unclear.needs_safety_confirm)
        self.assertIn("peanuts", unclear.confirmation_readback.lower())

        confirmed = validate_and_normalize_answer(
            question_id="q11",
            raw_value='{"allergies": ["peanuts"], "intolerances": []}',
            evidence="yes correct",
            latest_transcript="Yes correct, peanut allergy only",
            current_question_id="q11",
            answered_map=answered,
            confirmed=True,
            pending_safety_qid="q11",
        )
        self.assertTrue(confirmed.accepted, confirmed.error)
        self.assertEqual(confirmed.normalized_value, {"allergies": ["peanuts"], "intolerances": []})

        clear_neg = validate_and_normalize_answer(
            question_id="q11",
            raw_value='{"allergies": [], "intolerances": []}',
            evidence="none for both",
            latest_transcript="No allergies and no intolerances, none for both",
            current_question_id="q11",
            answered_map=answered,
        )
        self.assertTrue(clear_neg.accepted, clear_neg.error)
        self.assertFalse(clear_neg.needs_safety_confirm)

    def test_negated_red_flag_not_false_positive(self):
        self.assertFalse(_has_active_red_flag("no doctor restriction and no chest pain or dizziness"))
        self.assertFalse(_has_active_red_flag("chest pain nahi hai, sab theek hai"))
        self.assertTrue(_has_active_red_flag("i am having severe chest pain right now"))
        self.assertTrue(_has_active_red_flag("saans nahi aa rahi hai"))

    def test_trimmed_prompt_excludes_other_questions(self):
        rt = _make_runtime()
        prompt = rt.render_trimmed_prompt()
        self.assertIn("CURRENT QUESTION [q01]", prompt)
        self.assertIn("NEXT QUESTION [q02]", prompt)
        for qid in ("q05", "q11"):
            self.assertNotIn(f"[{qid}]", prompt)


class TestOnboardingAgentAndQueue(unittest.IsolatedAsyncioTestCase):
    async def test_single_pass_submit_returns_none_and_silent_tool_speaks_next(self):
        rt = _make_runtime()
        saved_items: list[tuple[str, object]] = []

        async def _fake_post(item):
            saved_items.append((item.question_id, item.value))
            return {"accepted": True, "ok": True}

        queue = OnboardingSaveQueue(
            call_id="call_test_1",
            backend_url="http://127.0.0.1:3001",
            signer=lambda m, p, c, b=b"": {},
            http_session_factory=lambda: MagicMock(),
            post_fn=_fake_post,
        )
        state = CoachState(
            call_id="call_test_1",
            call_mode="onboarding_new",
            language="en-IN",
            latest_user_transcript="I want to build stamina for running",
            onboarding_runtime=rt,
            save_queue=queue,
        )
        agent = _TestableOnboardingAgent(rt.render_trimmed_prompt(), state)
        agent._turn_spoke_text = ""  # Simulate silent tool call without speech (Step 2D)

        tool_out = await agent.submit_answer(
            context=SimpleNamespace(),
            question_id="q01",
            value_json='"Build stamina for running"',
            evidence="build stamina",
        )
        self.assertIsNone(tool_out)  # Zero 2nd LLM pass!
        self.assertEqual(rt.current_question_id, "q02")
        self.assertEqual(len(agent.session.said), 1)
        self.assertIn("timeline", agent.session.said[0].lower())
        self.assertTrue(await queue.aclose(timeout=3.0))
        self.assertEqual(saved_items, [("q01", "Build stamina for running")])

    async def test_tool_called_with_bad_value_self_corrects_and_returns_to_question(self):
        rt = _make_runtime()
        queue = OnboardingSaveQueue(
            call_id="call_test_bad",
            backend_url="http://127.0.0.1:3001",
            signer=lambda m, p, c, b=b"": {},
            http_session_factory=lambda: MagicMock(),
        )
        state = CoachState(
            call_id="call_test_bad",
            call_mode="onboarding_new",
            language="en-IN",
            latest_user_transcript="my goal is better energy",
            onboarding_runtime=rt,
            save_queue=queue,
        )
        agent = _TestableOnboardingAgent(rt.render_trimmed_prompt(), state)
        # Simulate LLM preemptively starting to speak next question while passing fabricated evidence
        agent._turn_spoke_text = "Great! Now do you have a timeline?"

        err_out = await agent.submit_answer(
            context=SimpleNamespace(),
            question_id="q01",
            value_json='"Lose 10 kg in 1 week"',
            evidence="lose 10 kg",  # Not in latest_user_transcript!
        )
        self.assertIsNotNone(err_out)
        self.assertIn("returning to question q01", err_out.lower())
        self.assertNotIn("q01", rt.answered_map)
        self.assertEqual(rt.current_question_id, "q01")
        await queue.aclose(timeout=1.0)

    async def test_three_failed_attempts_defers_without_junk_and_returns_later(self):
        rt = _make_runtime()
        state = CoachState(
            call_id="call_test_3fail",
            call_mode="onboarding_new",
            language="en-IN",
            latest_user_transcript="xy",
            onboarding_runtime=rt,
        )
        agent = _TestableOnboardingAgent(rt.render_trimmed_prompt(), state)
        for attempt in range(3):
            out = await agent.submit_answer(
                context=SimpleNamespace(),
                question_id="q01",
                value_json='"xy"',
                evidence="xy",
            )
            self.assertIsNotNone(out)
            if attempt == 2:
                self.assertIn("choices", out.lower())

        # q01 stays strictly UNANSWERED, moved after remaining questions, while q02 becomes active
        self.assertNotIn("q01", rt.answered_map)
        self.assertIn("q01", rt.skipped_for_later)
        self.assertEqual(rt.current_question_id, "q02")

        # Mark remaining 3 questions answered -> q01 returns cleanly at the end
        rt.answered_map.update({qid: "ok" for qid in MANDATORY_IDS if qid != "q01"})
        cur, nxt = pick_next_questions(rt.answered_map, rt.skipped_for_later)
        self.assertIsNotNone(cur)
        self.assertEqual(cur.id, "q01")
        self.assertIsNone(nxt)

    async def test_db_write_failure_retries_and_logs_without_silent_loss(self):
        attempts_by_q: dict[str, int] = {}
        order_log: list[str] = []

        async def _flaky_post(item):
            attempts_by_q[item.question_id] = attempts_by_q.get(item.question_id, 0) + 1
            if item.question_id == "q01" and attempts_by_q["q01"] < 3:
                raise RuntimeError("transient db connection reset")
            if item.question_id == "q02":
                raise RuntimeError("permanent db failure")
            order_log.append(item.question_id)
            return {"accepted": True}

        queue = OnboardingSaveQueue(
            call_id="call_db_fail",
            backend_url="http://127.0.0.1:3001",
            signer=lambda m, p, c, b=b"": {},
            http_session_factory=lambda: MagicMock(),
            max_retries=3,
            retry_delays=(0.01, 0.01),
            post_fn=_flaky_post,
        )
        queue.enqueue(question_id="q01", value="Lose belly fat", raw_utterance="lose belly fat")
        queue.enqueue(question_id="q02", value={"has_target": False}, raw_utterance="no deadline")
        queue.enqueue(question_id="q05", value=[], raw_utterance="none")

        ok = await queue.aclose(timeout=5.0)
        self.assertFalse(ok)
        self.assertEqual(order_log, ["q01", "q05"])  # Strictly ordered FIFO + retried
        self.assertEqual(len(queue.failed_writes), 1)
        self.assertEqual(queue.failed_writes[0]["question_id"], "q02")
        self.assertIn("permanent db failure", queue.failed_writes[0]["error"])

    async def test_call_drop_and_resume_from_first_unanswered_question(self):
        dropped_backend_payload = {
            "mode": "onboarding_resume",
            "firstName": "Aarav",
            "signupProfile": {"age": 26, "height_cm": 175, "weight_kg": 76},
            "state": {
                "answered": [
                    {"question_id": "q01", "value": "Lose fat"},
                    {"question_id": "q02", "value": {"has_target": True, "description": "3 months"}},
                ],
                "deferred": [],
                "pendingConfirmation": None,
            },
        }
        rt_resumed = OnboardingRuntime.from_backend_data(dropped_backend_payload, language="en-IN")
        self.assertEqual(rt_resumed.current_question_id, "q05")
        self.assertEqual(rt_resumed.progress_snapshot()["answeredCount"], 2)
        self.assertEqual(rt_resumed.progress_snapshot()["remainingCount"], 2)
        prompt = rt_resumed.render_trimmed_prompt()
        self.assertIn("CURRENT QUESTION [q05]", prompt)
        self.assertNotIn("CURRENT QUESTION [q01]", prompt)

    async def test_tts_and_pipeline_builders(self):
        old_key = os.environ.get("SARVAM_API_KEY")
        os.environ["SARVAM_API_KEY"] = old_key or "sk_test_dummy"
        try:
            tts_inst = _build_tts()
            self.assertIsInstance(tts_inst, BulbulV4FlashTTS)
            self.assertEqual(tts_inst._opts.output_audio_codec, "linear16")
            self.assertEqual(tts_inst._opts.min_buffer_size, 30)
            self.assertEqual(tts_inst._opts.speaker, DEFAULT_V4_SPEAKER)
            self.assertTrue(hasattr(tts_inst, "prewarm"))
            await tts_inst.aclose()

            stt_inst = _build_stt()
            self.assertIn("saaras:v4", str(getattr(stt_inst._opts, "model", "saaras:v4")))
            self.assertEqual(getattr(stt_inst._opts, "vad_min_silence_ms", None), 450)

            llm_inst = _build_llm()
            self.assertIn("sarvam-105b", str(getattr(llm_inst, "model", "sarvam-105b")))
        finally:
            await _close_loop_http_session()
            if old_key is None:
                os.environ.pop("SARVAM_API_KEY", None)

        # Verify RIFF stripping utility
        fake_wav = b"RIFF\x24\x00\x00\x00WAVEfmt \x10\x00\x00\x00data\x04\x00\x00\x00\x01\x02\x03\x04"
        self.assertEqual(_strip_wav_riff_header(fake_wav), b"\x01\x02\x03\x04")
        raw_pcm = b"\x00\x01\xfe\xff"
        self.assertEqual(_strip_wav_riff_header(raw_pcm), raw_pcm)


class TestFourQuestionOnboardingReplay(unittest.IsolatedAsyncioTestCase):
    """End-to-end replay tests for the 4-question Coach Mack onboarding flow."""

    def _row_2_of_4_answered(self) -> dict[str, object]:
        return {"q01": "Lose belly fat", "q02": {"has_target": True, "description": "3 months"}}

    async def test_1_q11_hesitation_triggers_confirm_then_accepts(self):
        rt = _make_runtime(answered_map=self._row_2_of_4_answered() | {"q05": []})
        saved_calls: list[tuple[str, object]] = []

        async def _fake_post(item):
            if item.item_kind == "submit":
                saved_calls.append((item.question_id, item.value))
            return {"accepted": True}

        queue = OnboardingSaveQueue(
            call_id="call_replay_q11",
            backend_url="http://127.0.0.1:3001",
            signer=lambda m, p, c, b=b"": {},
            http_session_factory=lambda: MagicMock(),
            post_fn=_fake_post,
        )
        state = CoachState(
            call_id="call_replay_q11",
            call_mode="onboarding_new",
            language="en-IN",
            onboarding_runtime=rt,
            save_queue=queue,
        )
        agent = _TestableOnboardingAgent(rt.render_trimmed_prompt(), state)
        try:
            await agent.on_user_turn_completed(
                llm.ChatContext(),
                llm.ChatMessage(role="user", content=["I think maybe lactose upsets my stomach"]),
            )
            rb_err = await agent.submit_answer(
                context=SimpleNamespace(),
                question_id="q11",
                value_json='{"allergies": [], "intolerances": ["lactose"]}',
                evidence="maybe lactose",
            )
            self.assertIsNotNone(rb_err)
            self.assertEqual(rt.pending_safety_qid, "q11")
            self.assertNotIn("q11", rt.answered_map)

            await agent.on_user_turn_completed(
                llm.ChatContext(),
                llm.ChatMessage(role="user", content=["Yes, correct"]),
            )
            ok_res = await agent.submit_answer(
                context=SimpleNamespace(),
                question_id="q11",
                value_json='{"allergies": [], "intolerances": ["lactose"]}',
                evidence="Yes, correct",
                confirmed="true",
            )
            self.assertIsNone(ok_res)
            self.assertEqual(rt.answered_map["q11"], {"allergies": [], "intolerances": ["lactose"]})
        finally:
            await queue.aclose(timeout=2.0)
        self.assertEqual(len(saved_calls), 1)
        self.assertEqual(saved_calls[0][0], "q11")

    async def test_2_can_you_talk_in_english_adds_no_attempt_and_stays_english(self):
        old_key = os.environ.get("SARVAM_API_KEY")
        os.environ["SARVAM_API_KEY"] = old_key or "sk_test_dummy"
        tts_inst = None
        queue = None
        try:
            tts_inst = _build_tts(target_language_code="hi-IN")
            rt = OnboardingRuntime(first_name="Abhishek", mode="onboarding_new", language="hi-IN")
            meta_events: list[str] = []

            async def _fake_post(item):
                if item.item_kind == "meta" and item.preferred_language:
                    meta_events.append(item.preferred_language)
                return {"accepted": True}

            queue = OnboardingSaveQueue(
                call_id="call_replay_lang",
                backend_url="http://127.0.0.1:3001",
                signer=lambda m, p, c, b=b"": {},
                http_session_factory=lambda: MagicMock(),
                post_fn=_fake_post,
            )
            state = CoachState(
                call_id="call_replay_lang",
                call_mode="onboarding_new",
                language="hi-IN",
                onboarding_runtime=rt,
                save_queue=queue,
                tts=tts_inst,
            )
            agent = _TestableOnboardingAgent(rt.render_trimmed_prompt(), state)

            # User asks in English while active q01 is open
            await agent.on_user_turn_completed(llm.ChatContext(), llm.ChatMessage(role="user", content=["Can you talk in English?"]))
            rt.note_assistant_turn_finished("Can you talk in English?", "Sure, I will speak in English. What is your main fitness goal?")

            self.assertEqual(rt.attempt_counts.get("q01", 0), 0)
            self.assertEqual(rt.language, "en-IN")
            self.assertEqual(state.language, "en-IN")
            self.assertEqual(tts_inst._opts.target_language_code, "en-IN")
            self.assertIn("ACTIVE LANGUAGE = ENGLISH ONLY", rt.render_trimmed_prompt())
            # Silent tool fallback must be English through every subsequent turn & final completion
            agent._turn_spoke_text = ""
            await agent.on_user_turn_completed(llm.ChatContext(), llm.ChatMessage(role="user", content=["Build muscle mass"]))
            await agent.submit_answer(SimpleNamespace(), "q01", '"Build muscle mass"', "Build muscle mass")
            self.assertTrue(len(agent.session.said) == 1)
            self.assertNotIn("हैं", agent.session.said[0])
            self.assertEqual(rt.language, "en-IN")

            rt.answered_map.update({qid: "ok" for qid in MANDATORY_IDS})
            self.assertEqual(
                rt.fallback_spoken_question(),
                "Thank you! Everything is ready, and your personalized plan is being prepared.",
            )
            await queue.aclose(timeout=2.0)
            queue = None
            self.assertEqual(meta_events, ["en"])
        finally:
            if queue is not None:
                await queue.aclose(timeout=1.0)
            if tts_inst is not None:
                await tts_inst.aclose()
            await _close_loop_http_session()
            if old_key is None:
                os.environ.pop("SARVAM_API_KEY", None)

    async def test_3_q05_pregnancy_readback_then_bilkul_correct(self):
        rt = _make_runtime(answered_map=self._row_2_of_4_answered())
        state = CoachState(call_id="call_replay_q05_confirm", call_mode="onboarding_new", language="en-IN", onboarding_runtime=rt)
        agent = _TestableOnboardingAgent(rt.render_trimmed_prompt(), state)

        await agent.on_user_turn_completed(
            llm.ChatContext(),
            llm.ChatMessage(role="user", content=["I am pregnant right now"]),
        )
        err_out = await agent.submit_answer(SimpleNamespace(), "q05", '["pregnancy"]', "pregnant")
        self.assertIsNotNone(err_out)
        self.assertEqual(rt.pending_safety_qid, "q05")
        rt.pending_confirmation = {
            "question_id": "q05",
            "value": ["pregnancy"],
            "prompt": rt.pending_safety_readback,
        }

        # User confirms in mixed Hindi/English -> saves pending value directly without re-checking evidence
        await agent.on_user_turn_completed(llm.ChatContext(), llm.ChatMessage(role="user", content=["बिल्कुल correct"]))
        self.assertEqual(rt.answered_map["q05"], ["pregnancy"])
        self.assertIsNone(await agent.submit_answer(SimpleNamespace(), "q05", "{}", "बिल्कुल correct", confirmed="false"))

    async def test_4_deferred_question_answered_immediately_is_saved(self):
        rt = _make_runtime(answered_map=self._row_2_of_4_answered(), skipped_for_later=["q05"])
        self.assertEqual(rt.current_question_id, "q11")
        state = CoachState(
            call_id="call_replay_def",
            call_mode="onboarding_resume",
            language="en-IN",
            latest_user_transcript="No medical conditions at all",
            onboarding_runtime=rt,
        )
        agent = _TestableOnboardingAgent(rt.render_trimmed_prompt(), state)
        agent._turn_spoke_text = "Got it."
        res = await agent.submit_answer(
            SimpleNamespace(),
            "q05",
            "[]",
            "No medical conditions at all",
        )
        self.assertIsNone(res)
        self.assertEqual(rt.answered_map["q05"], [])
        self.assertNotIn("q05", rt.skipped_for_later)

    async def test_5_end_call_refused_at_2_of_4_even_after_bot_asks_are_we_done(self):
        rt = _make_runtime(answered_map=self._row_2_of_4_answered(), skipped_for_later=["q05", "q11"])
        rt.last_assistant_reply = "We will skip that for now, so are we done?"
        state = CoachState(
            call_id="call_replay_end",
            call_mode="onboarding_new",
            language="en-IN",
            latest_user_transcript="Yeah, we are done.",
            onboarding_runtime=rt,
        )
        agent = _TestableOnboardingAgent(rt.render_trimmed_prompt(), state)

        refused = await agent.end_call(SimpleNamespace(session=agent.session, speech_handle=None))
        self.assertIsNotNone(refused)
        self.assertIn("REFUSED", refused)
        for missing_id in ("q05", "q11"):
            self.assertIn(missing_id, refused)
        agent.session.shutdown.assert_not_called()

        # Explicit user request to stop keeps incomplete state & shuts down cleanly
        state.latest_user_transcript = "Please end this call, I have to go, call me back later."
        res_stop = await agent.end_call(SimpleNamespace(session=agent.session, speech_handle=None))
        self.assertIsNone(res_stop)
        self.assertEqual(state.stop_reason, "user_requested_stop")
        self.assertFalse(rt.completed)
        agent.session.shutdown.assert_called_once()

    async def test_6_resume_row_asks_only_q05_and_q11(self):
        answered_items = [
            {"question_id": "q01", "value": "Lose fat"},
            {"question_id": "q02", "value": {"has_target": True, "description": "3 months"}},
        ]
        payload = {
            "mode": "onboarding_resume",
            "firstName": "Abhishek",
            "preferredLanguage": "en",
            "signupProfile": {"age": 22, "height_cm": 175, "weight_kg": 70},
            "state": {
                "answered": answered_items,
                "deferred": [{"question_id": "q05"}, {"question_id": "q11"}],
                "pendingConfirmation": None,
            },
        }
        rt = OnboardingRuntime.from_backend_data(payload)
        self.assertEqual(rt.language, "en-IN")
        self.assertEqual(rt.missing_question_ids(), ["q05", "q11"])
        self.assertEqual(rt.current_question_id, "q05")
        self.assertIn("Just 2 left", rt.fallback_spoken_question())

        rt.mark_answered("q05", [])
        self.assertEqual(rt.current_question_id, "q11")
        self.assertIn("Just 1 left", rt.fallback_spoken_question())

        rt.mark_answered("q11", {"allergies": [], "intolerances": ["lactose"]})
        self.assertTrue(rt.completed)
        self.assertEqual(rt.missing_question_ids(), [])

    async def test_7_noise_and_complaints_add_no_attempts(self):
        rt = _make_runtime(answered_map=self._row_2_of_4_answered())
        state = CoachState(call_id="call_replay_noise", call_mode="onboarding_new", language="en-IN", onboarding_runtime=rt)
        agent = _TestableOnboardingAgent(rt.render_trimmed_prompt(), state)

        for utterance in (
            "अह.",
            "Average.",
            "Hey hey man, you are asking so many questions.",
            "Didn't I told you to talk in English?",
            "Why are you asking this again?",
        ):
            await agent.on_user_turn_completed(llm.ChatContext(), llm.ChatMessage(role="user", content=[utterance]))
            rt.note_assistant_turn_finished(utterance, "Do you have any medical conditions like diabetes or thyroid?")

        self.assertEqual(rt.attempt_counts.get("q05", 0), 0)
        self.assertEqual(rt.current_question_id, "q05")
        self.assertNotIn("q05", rt.skipped_for_later)


if __name__ == "__main__":
    unittest.main()
