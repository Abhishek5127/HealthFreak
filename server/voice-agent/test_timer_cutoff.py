import asyncio
import importlib.util
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

VOICE_AGENT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(VOICE_AGENT_DIR))

os.environ.setdefault("SARVAM_API_KEY", "test_dummy_sarvam_key")

spec = importlib.util.spec_from_file_location("hf_agent", VOICE_AGENT_DIR / "agent.py")
agent_mod = importlib.util.module_from_spec(spec)
assert spec and spec.loader
spec.loader.exec_module(agent_mod)


class DummyCoachState:
    def __init__(self, call_mode="normal", language="en-IN"):
        self.call_mode = call_mode
        self.language = language
        self.stop_reason = "completed"
        self.room = None


class DummySession:
    def __init__(self):
        self.warnings = []
        self.saids = []
        self.shut_down = False

    def generate_reply(self, instructions=""):
        self.warnings.append(instructions)

    def say(self, text=""):
        self.saids.append(text)
        return None

    def shutdown(self):
        self.shut_down = True


class DummyJobCtx:
    def __init__(self):
        self.deleted_room = False
        self.shut_down = False

    async def delete_room(self):
        self.deleted_room = True

    def shutdown(self):
        self.shut_down = True


class CallTimerCutoffTests(unittest.TestCase):
    def test_timer_plan_respects_remaining_and_8min_cap(self):
        # 75 min Pro balance still caps a single call at 480s (8 min) with 1-min warning at 420s
        limit_s, warn_s = agent_mod.compute_call_timer_plan(4500, 480)
        self.assertEqual(limit_s, 480)
        self.assertEqual(warn_s, 420)

        # Starter 300s (5 min) -> warn at 240s, cutoff at 300s
        limit_s, warn_s = agent_mod.compute_call_timer_plan(300, 300)
        self.assertEqual(limit_s, 300)
        self.assertEqual(warn_s, 240)

        # Short remaining 50s -> no separate 1-min warning, cuts off at 50s
        limit_s, warn_s = agent_mod.compute_call_timer_plan(50, 480)
        self.assertEqual(limit_s, 50)
        self.assertIsNone(warn_s)

        # Zero remaining -> (0, None) refuses session immediately
        limit_s, warn_s = agent_mod.compute_call_timer_plan(0, 480)
        self.assertEqual(limit_s, 0)
        self.assertIsNone(warn_s)

    def test_duration_enforcer_warns_one_minute_before_and_shuts_down(self):
        async def run_flow():
            session = DummySession()
            state = DummyCoachState(call_mode="onboarding_resume", language="en-IN")
            job_ctx = DummyJobCtx()
            sleeps = []

            async def fast_sleep(sec):
                sleeps.append(sec)

            with patch.object(agent_mod.asyncio, "sleep", side_effect=fast_sleep):
                await agent_mod._run_call_duration_enforcer(
                    session=session,
                    coach_state=state,
                    effective_limit=180,
                    warning_at=120,
                    room=None,
                    job_ctx=job_ctx,
                )

            self.assertEqual(sleeps[:2], [120, 60])
            self.assertEqual(len(session.warnings), 1)
            self.assertIn("1 minute", session.warnings[0])
            self.assertEqual(len(session.saids), 1)
            self.assertIn("Coach Chat", session.saids[0])
            self.assertEqual(state.stop_reason, "time_limit")
            self.assertTrue(session.shut_down)
            self.assertTrue(job_ctx.deleted_room)
            self.assertTrue(job_ctx.shut_down)

        asyncio.run(run_flow())


if __name__ == "__main__":
    unittest.main()
