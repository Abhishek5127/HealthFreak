import asyncio
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parent / "coach"))

from opener_budget import OpenerBudget, detect_self_introduction, filter_streaming_opener, strip_midcall_self_intro  # noqa: E402
from context_pack import ContextPack, ProfileEssential  # noqa: E402
import agent as agent_mod  # noqa: E402


class TestCoachFixes(unittest.TestCase):
    def setUp(self):
        OpenerBudget.reset_session("test_intro_sess")

    def test_detect_and_strip_self_intro_midcall(self):
        # Turn 0 allows once; turn 1+ deterministically strips leading and inline self-intros
        r0, act0, _ = OpenerBudget.process_reply(
            "test_intro_sess",
            "मैं Coach Mack हूँ। आज आप कैसा महसूस कर रहे हैं?",
            path="unit_test",
        )
        self.assertIn("Coach Mack", r0)
        self.assertEqual(act0, "none")

        r1, act1, _ = OpenerBudget.process_reply(
            "test_intro_sess",
            "मैं Coach Mack हूँ। आज आपने नाश्ते में क्या खाया?",
            path="unit_test",
        )
        self.assertEqual(act1, "stripped")
        self.assertEqual(r1, "आज आपने नाश्ते में क्या खाया?")

        r2, act2, _ = OpenerBudget.process_reply(
            "test_intro_sess",
            "बढ़िया सवाल। मैं Coach Mack हूँ। आज 8,000 steps पूरे कीजिए।",
            path="unit_test",
        )
        self.assertEqual(act2, "stripped")
        self.assertNotIn("Coach Mack", r2)
        self.assertIn("steps", r2)

        # Standalone helper also strips English variants
        cleaned, did = strip_midcall_self_intro("I am Coach Mack. Drink 2 glasses of water.")
        self.assertTrue(did)
        self.assertEqual(cleaned, "Drink 2 glasses of water.")

    def test_streaming_opener_strips_repeated_intro(self):
        async def _run():
            OpenerBudget.reset_session("test_stream_intro")
            # Simulate turn 0 already happened
            st = OpenerBudget.get_state("test_stream_intro")
            st.turn_index = 1
            st.self_intro_used = True
            st.sentences_since_last_opener = 2

            async def gen():
                for chunk in ["मैं ", "Coach Mack ", "हूँ। ", "आज 20 मिनट वॉक कीजिए।"]:
                    yield chunk

            collected = []
            async for out in filter_streaming_opener(gen(), user_name="Abhishek", session_id="test_stream_intro"):
                collected.append(out)
            joined = "".join(collected)
            self.assertNotIn("Coach Mack", joined)
            self.assertIn("वॉक", joined)

        asyncio.run(_run())

    def test_instructions_have_no_greeting_leak_and_list_new_tools(self):
        pack = ContextPack(profile=ProfileEssential(first_name="Abhishek", diet_type="vegetarian"))
        prompt = agent_mod._build_instructions(pack, is_anonymous=False)
        self.assertNotIn('Greeting: "मैं Coach Mack हूँ"', prompt)
        self.assertIn("NEVER repeat", prompt)
        self.assertIn("log_sleep", prompt)
        self.assertIn("log_water", prompt)
        self.assertIn("suggest_workout", prompt)
        self.assertIn("end_call", prompt)
        self.assertIn("Diet: vegetarian", prompt)

    def test_normal_agent_has_sleep_water_and_custom_end_call(self):
        st = agent_mod.CoachState(call_id="call_test_1", user_id="usr_test_1")
        ag = agent_mod.NormalCoachAgent("test instructions", st)
        tool_names = {getattr(getattr(t, "info", None), "name", None) for t in ag.tools}
        self.assertTrue({"log_meal", "log_sleep", "log_water", "log_workout", "suggest_workout", "create_plan_draft", "end_call"}.issubset(tool_names))
        self.assertTrue(hasattr(ag, "log_sleep"))
        self.assertTrue(hasattr(ag, "log_water"))
        self.assertTrue(hasattr(ag, "log_meal"))
        self.assertTrue(hasattr(ag, "end_call"))

    def test_log_workout_blocks_sleep_misrouting(self):
        async def _run():
            st = agent_mod.CoachState(call_id="call_test_1", user_id="usr_test_1")
            ag = agent_mod.NormalCoachAgent("test instructions", st)
            ctx = MagicMock()
            res = await ag.log_workout(ctx, exercise_name="Restorative sleep / recovery", duration_minutes=360)
            self.assertIn("log_sleep", res)

        asyncio.run(_run())

    def test_shutdown_room_publishes_call_ended_event(self):
        async def _run():
            room = MagicMock()
            room.local_participant.publish_data = AsyncMock()
            st = agent_mod.CoachState(call_id="call_test_2", user_id="usr_test_2", room=room)
            sess = MagicMock()
            ctx = MagicMock()
            ctx.session = sess

            await agent_mod._shutdown_agent_room(ctx, st, reason="agent_ended")
            room.local_participant.publish_data.assert_called_once()
            raw_bytes = room.local_participant.publish_data.call_args.args[0]
            payload = json.loads(raw_bytes.decode("utf-8"))
            self.assertEqual(payload["type"], "call_ended")
            self.assertEqual(payload["reason"], "agent_ended")
            sess.shutdown.assert_called_once()

        asyncio.run(_run())


if __name__ == "__main__":
    unittest.main()
