"""
Ordered, retry-capable background persistence queue for accepted onboarding answers.

Keeps voice replies strictly non-blocking (`submit_answer` never waits on database RTT),
preserves ordering per question/answer, retries transient failures with backoff, records
permanent failures in `failed_writes` (never losing errors silently), and supports `flush()`
at call end.
"""
from __future__ import annotations

import asyncio
import json
import logging
import time
import uuid
from dataclasses import dataclass, field
from typing import Any, Awaitable, Callable, Dict, List, Optional

import aiohttp

logger = logging.getLogger("HealthFreakVoiceAgent.OnboardingSaveQueue")


@dataclass
class OnboardingWriteItem:
    question_id: str
    value: Any
    raw_utterance: str
    verdict: str = "valid"
    item_kind: str = "submit"  # "submit" | "meta"
    partial_value: Optional[Dict[str, Any]] = None
    preferred_language: Optional[str] = None
    turn_id: str = field(default_factory=lambda: uuid.uuid4().hex[:12])
    attempts: int = 0
    enqueued_at: float = field(default_factory=time.time)
    last_error: Optional[str] = None


class OnboardingSaveQueue:
    """
    Single-worker ordered FIFO queue that writes accepted onboarding answers to the
    backend draft store (`POST /api/coach/onboarding/submit`) in the background.
    """

    def __init__(
        self,
        *,
        call_id: str,
        backend_url: str,
        signer: Callable[[str, str, str, bytes], Dict[str, str]],
        http_session_factory: Callable[[], aiohttp.ClientSession],
        max_retries: int = 3,
        retry_delays: tuple[float, ...] = (0.15, 0.5, 1.5),
        on_state_update: Optional[Callable[[Dict[str, Any]], Awaitable[None] | None]] = None,
        post_fn: Optional[Callable[[OnboardingWriteItem], Awaitable[Dict[str, Any]]]] = None,
    ) -> None:
        self.call_id = call_id
        self.backend_url = backend_url.rstrip("/")
        self._signer = signer
        self._http_session_factory = http_session_factory
        self._max_retries = max(1, max_retries)
        self._retry_delays = retry_delays
        self._on_state_update = on_state_update
        self._post_fn = post_fn

        self._queue: asyncio.Queue[Optional[OnboardingWriteItem]] = asyncio.Queue()
        self._worker_task: Optional[asyncio.Task[None]] = None
        self.succeeded_writes: List[str] = []
        self.failed_writes: List[Dict[str, Any]] = []
        self.latest_server_state: Optional[Dict[str, Any]] = None
        self._closed = False

    def start(self) -> None:
        if self._worker_task is None or self._worker_task.done():
            self._worker_task = asyncio.create_task(self._worker_loop())

    def enqueue(
        self,
        *,
        question_id: str,
        value: Any,
        raw_utterance: str,
        verdict: str = "valid",
        turn_id: Optional[str] = None,
    ) -> OnboardingWriteItem:
        if self._closed:
            raise RuntimeError("OnboardingSaveQueue is already closed")
        self.start()
        item = OnboardingWriteItem(
            question_id=question_id,
            value=value,
            raw_utterance=raw_utterance,
            verdict=verdict,
            item_kind="submit",
            turn_id=turn_id or uuid.uuid4().hex[:12],
        )
        self._queue.put_nowait(item)
        return item

    def enqueue_meta(
        self,
        *,
        partial_question_id: Optional[str] = None,
        partial_value: Optional[Dict[str, Any]] = None,
        preferred_language: Optional[str] = None,
    ) -> OnboardingWriteItem:
        """Persist partial field values and user language preference cleanly in background."""
        if self._closed:
            raise RuntimeError("OnboardingSaveQueue is already closed")
        self.start()
        item = OnboardingWriteItem(
            question_id=partial_question_id or "_meta",
            value=None,
            raw_utterance="",
            verdict="incomplete",
            item_kind="meta",
            partial_value=partial_value,
            preferred_language=preferred_language,
        )
        self._queue.put_nowait(item)
        return item

    async def flush(self, timeout: float = 15.0) -> bool:
        """Drain all queued writes cleanly before call shutdown. Returns True if all succeeded."""
        if self._worker_task is None:
            return len(self.failed_writes) == 0
        try:
            await asyncio.wait_for(self._queue.join(), timeout=timeout)
        except asyncio.TimeoutError:
            logger.error(
                f"[SaveQueue] Timed out waiting {timeout}s to flush queue for call {self.call_id}"
            )
            return False
        return len(self.failed_writes) == 0

    async def aclose(self, timeout: float = 10.0) -> bool:
        self._closed = True
        ok = await self.flush(timeout=timeout)
        if self._worker_task and not self._worker_task.done():
            await self._queue.put(None)
            try:
                await asyncio.wait_for(self._worker_task, timeout=2.0)
            except asyncio.TimeoutError:
                self._worker_task.cancel()
        return ok

    async def _worker_loop(self) -> None:
        while True:
            item = await self._queue.get()
            if item is None:
                self._queue.task_done()
                break
            try:
                await self._write_with_retries(item)
            except Exception as err:  # pragma: no cover - defensive belt-and-suspenders
                logger.exception(f"[SaveQueue] Unhandled error writing {item.question_id}: {err}")
                self._record_failure(item, str(err))
            finally:
                self._queue.task_done()

    async def _write_with_retries(self, item: OnboardingWriteItem) -> None:
        last_err = ""
        for attempt in range(self._max_retries):
            item.attempts = attempt + 1
            try:
                res = await (self._post_fn(item) if self._post_fn else self._default_post(item))
                # If server safety layer returned needsConfirmation=True despite Python already
                # completing validation/readback, send /onboarding/confirm immediately.
                if res.get("needsConfirmation") and res.get("pendingConfirmationId") == item.question_id:
                    res = await self._send_confirm(item.question_id, True)
                if res.get("accepted") or res.get("ok") or res.get("success"):
                    self.succeeded_writes.append(item.question_id)
                    if isinstance(res.get("state"), dict):
                        self.latest_server_state = res["state"]
                        if self._on_state_update:
                            maybe = self._on_state_update(res["state"])
                            if asyncio.iscoroutine(maybe):
                                await maybe
                    logger.info(
                        f"[SaveQueue] Saved {item.question_id} for call {self.call_id} "
                        f"(attempt {item.attempts}, completed={bool(res.get('completed'))})"
                    )
                    return
                last_err = str(res.get("reason") or res.get("error") or f"Rejected payload: {res}")
                if res.get("staleCall"):
                    logger.warning(f"[SaveQueue] Stale call detected on {item.question_id}: {last_err}")
                    self._record_failure(item, last_err)
                    return
            except Exception as exc:
                last_err = f"{type(exc).__name__}: {exc}"

            if attempt < self._max_retries - 1:
                delay = self._retry_delays[min(attempt, len(self._retry_delays) - 1)]
                logger.warning(
                    f"[SaveQueue] Retry {attempt + 1}/{self._max_retries - 1} for {item.question_id} "
                    f"in {delay}s ({last_err})"
                )
                await asyncio.sleep(delay)

        self._record_failure(item, last_err)

    def _record_failure(self, item: OnboardingWriteItem, reason: str) -> None:
        item.last_error = reason
        entry = {
            "question_id": item.question_id,
            "turn_id": item.turn_id,
            "attempts": item.attempts,
            "error": reason,
            "value": item.value,
            "raw_utterance": item.raw_utterance,
            "timestamp": time.time(),
        }
        self.failed_writes.append(entry)
        logger.error(
            f"[SaveQueue] PERMANENT WRITE FAILURE call={self.call_id} q={item.question_id} "
            f"attempts={item.attempts}: {reason}"
        )

    async def _default_post(self, item: OnboardingWriteItem) -> Dict[str, Any]:
        if item.item_kind == "meta":
            path = "/api/coach/onboarding/meta"
            body_dict = {}
            if item.question_id and item.question_id != "_meta" and item.partial_value:
                body_dict["partial_question_id"] = item.question_id
                body_dict["partial_value"] = item.partial_value
            if item.preferred_language:
                body_dict["preferred_language"] = item.preferred_language
        else:
            path = "/api/coach/onboarding/submit"
            body_dict = {
                "question_id": item.question_id,
                "value": item.value,
                "verdict": item.verdict,
                "raw_utterance": item.raw_utterance,
                "turn_id": item.turn_id,
            }
        body_bytes = json.dumps(body_dict).encode("utf-8")
        headers = self._signer("POST", path, self.call_id, body_bytes)
        headers["Content-Type"] = "application/json"
        sess = self._http_session_factory()
        async with sess.post(
            f"{self.backend_url}{path}",
            headers=headers,
            data=body_bytes,
            timeout=aiohttp.ClientTimeout(total=6.0),
        ) as resp:
            try:
                data = await resp.json()
            except Exception:
                txt = await resp.text()
                data = {"ok": False, "error": f"HTTP {resp.status}: {txt[:200]}"}
            if resp.status >= 500:
                raise RuntimeError(f"HTTP {resp.status}: {data}")
            if resp.status == 409:
                return {"ok": False, "staleCall": True, **data}
            return data if isinstance(data, dict) else {"ok": False, "error": "Invalid JSON"}

    async def _send_confirm(self, question_id: str, confirmed: bool) -> Dict[str, Any]:
        path = "/api/coach/onboarding/confirm"
        body_bytes = json.dumps({"question_id": question_id, "confirmed": confirmed}).encode("utf-8")
        headers = self._signer("POST", path, self.call_id, body_bytes)
        headers["Content-Type"] = "application/json"
        sess = self._http_session_factory()
        async with sess.post(
            f"{self.backend_url}{path}",
            headers=headers,
            data=body_bytes,
            timeout=aiohttp.ClientTimeout(total=6.0),
        ) as resp:
            data = await resp.json()
            return data if isinstance(data, dict) else {"ok": False, "error": "Invalid confirm JSON"}
