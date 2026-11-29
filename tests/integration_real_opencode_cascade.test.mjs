// SPDX-License-Identifier: MIT
import test from "node:test"
import assert from "node:assert/strict"
import { startFakeLlm } from "./helpers/fake-llm-server.mjs"
import { FAILURE, rig, skip } from "./helpers/real-opencode-rig.mjs"

test("real opencode: a vibeultrax failure follow-up runs on the next tier, on the wire and in the session record", { skip, timeout: 400000 }, async () => {
  const llm = await startFakeLlm()
  const r = rig(llm, "vibeultrax")
  try {
    const sid = await r.turn("say ok")
    const first = llm.requests.length
    assert.ok(first > 0)
    assert.deepEqual([...new Set(llm.requests.map((q) => q.model))], ["cheap-m"])
    await r.turn(FAILURE, sid)
    assert.deepEqual([...new Set(llm.requests.slice(first).map((q) => q.model))], ["medium-m"])
    const second = llm.requests.length
    await r.turn(FAILURE, sid)
    assert.deepEqual([...new Set(llm.requests.slice(second).map((q) => q.model))], ["brain-m"])
    assert.deepEqual(await r.assistantModels(sid), ["cheap-m", "medium-m", "brain-m"])
  } finally {
    await llm.close()
    r.cleanup()
  }
})

test("real opencode: vibeqmax keeps the configured model on a failure follow-up", { skip, timeout: 400000 }, async () => {
  const llm = await startFakeLlm()
  const r = rig(llm, "vibeqmax")
  try {
    const sid = await r.turn("say ok")
    await r.turn(FAILURE, sid)
    assert.deepEqual([...new Set(llm.requests.map((q) => q.model))], ["cheap-m"])
  } finally {
    await llm.close()
    r.cleanup()
  }
})

test("real opencode: the escalated tier gets the task and the failure, not the cheap tier's transcript", { skip, timeout: 400000 }, async () => {
  const TASK = "Implement the clock class in clock.cpp so the tests pass"
  const llm = await startFakeLlm({ reply: (body) => body.model === "cheap-m" ? "CHEAP-TIER-TRANSCRIPT" : "ok" })
  const r = rig(llm, "vibeultrax")
  try {
    const sid = await r.turn(TASK)
    const first = llm.requests.length
    await r.turn(FAILURE, sid)
    const sent = llm.requests.slice(first).filter((q) => q.model === "medium-m")
    assert.ok(sent.length > 0)
    for (const q of sent) {
      const text = JSON.stringify(q.messages)
      assert.ok(text.includes("clock class in clock.cpp"), "the task is kept")
      assert.ok(text.includes("was not declared in this scope"), "the failure is kept")
      assert.ok(!text.includes("CHEAP-TIER-TRANSCRIPT"), "the cheap tier's transcript is not resent")
    }
    const second = llm.requests.length
    await r.turn("thanks, now also add operator== to the clock", sid)
    const after = llm.requests.slice(second)
    assert.deepEqual([...new Set(after.map((q) => q.model))], ["cheap-m"])
    for (const q of after) assert.ok(!JSON.stringify(q.messages).includes("CHEAP-TIER-TRANSCRIPT"))
  } finally {
    await llm.close()
    r.cleanup()
  }
})
