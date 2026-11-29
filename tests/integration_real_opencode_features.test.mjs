// SPDX-License-Identifier: MIT
import test from "node:test"
import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { startFakeLlm } from "./helpers/fake-llm-server.mjs"
import { rig, skip } from "./helpers/real-opencode-rig.mjs"

const TASK = "Implement the clock class in clock.cpp with add and subtract minutes, then run the tests to verify it"
const PLAN = [
  { id: "1", content: "implement the clock class", status: "completed", priority: "high" },
  { id: "2", content: "run the tests to verify", status: "pending", priority: "high" },
]
const DONE = PLAN.map((t) => ({ ...t, status: "completed" }))
const CLOCK = "class Clock {};\n"

function texts(messages, role) {
  return messages.filter((m) => m.role === role).map((m) => typeof m.content === "string" ? m.content : JSON.stringify(m.content))
}

function planScript(body) {
  if (!(body.tools || []).length) return "clock task"
  const msgs = body.messages || []
  const tools = msgs.filter((m) => m.role === "tool").length
  const last = msgs[msgs.length - 1]
  const lastText = last?.role === "user" ? JSON.stringify(last.content) : ""
  if (tools === 0) return { toolCalls: [{ name: "write", args: { filePath: "clock.cpp", content: CLOCK } }] }
  if (tools === 1) return { toolCalls: [{ name: "todowrite", args: { todos: PLAN } }] }
  if (tools === 2) return { toolCalls: [{ name: "write", args: { filePath: "clock.cpp", content: CLOCK } }] }
  if (tools === 3 && !/pending steps/.test(lastText)) return "done"
  if (tools === 3) return { toolCalls: [{ name: "todowrite", args: { todos: DONE } }] }
  return "finished"
}

for (const how of ["opencode run", "opencode serve"]) test(`real opencode (${how}): the plan gate asks for a plan and refuses a write before it${how === "opencode serve" ? ", and continues a stop with pending steps" : ""}`, { skip, timeout: 400000 }, async () => {
  const llm = await startFakeLlm({ reply: planScript })
  const r = rig(llm, null, { env: { VIBEOS_PLAN_GATE: "1" } })
  try {
    if (how === "opencode run") await r.turn(TASK)
    else await r.serveTurn(TASK)
    const main = llm.requests.filter((q) => q.tools.length)
    assert.ok(main.length >= 4, `model calls: ${main.length}`)
    assert.ok(texts(main[0].messages, "system").some((t) => t.includes("Plan before you edit")), "the plan directive is in the system prompt")
    const firstWrite = texts(main[1].messages, "tool").join("\n")
    assert.match(firstWrite, /No plan yet/, "the write before a plan is refused")
    assert.ok(existsSync(join(r.proj, "clock.cpp")), "the write after the plan lands")
    assert.equal(readFileSync(join(r.proj, "clock.cpp"), "utf8"), CLOCK)
    const continued = main.some((q) => texts(q.messages, "user").some((t) => t.includes("pending steps") && t.includes("run the tests to verify")))
    if (how === "opencode serve") assert.ok(continued, "a stop with a pending step gets a continuation naming that step")
  } finally {
    await llm.close()
    r.cleanup()
  }
})

test("real opencode: without the plan gate a write before a plan goes through", { skip, timeout: 400000 }, async () => {
  const llm = await startFakeLlm({ reply: (body) => {
    if (!(body.tools || []).length) return "clock task"
    const tools = (body.messages || []).filter((m) => m.role === "tool").length
    return tools === 0 ? { toolCalls: [{ name: "write", args: { filePath: "clock.cpp", content: CLOCK } }] } : "done"
  } })
  const r = rig(llm, null)
  try {
    await r.turn(TASK)
    assert.equal(readFileSync(join(r.proj, "clock.cpp"), "utf8"), CLOCK)
  } finally {
    await llm.close()
    r.cleanup()
  }
})
