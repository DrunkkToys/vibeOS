// SPDX-License-Identifier: MIT
import assert from "node:assert/strict"
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { tmpdir } from "node:os"
import { spawn, spawnSync } from "node:child_process"
import { installVibeTierAgentsInConfig } from "../../scripts/lib/vibe-tier-agents.mjs"
import { startServer } from "../../scripts/e2e/codebench/serve.mjs"

export const REPO = resolve(import.meta.dirname, "../..")
const BUNDLE = join(REPO, "dist/vibeOS.js")
const OPENCODE = process.env.VIBEOS_TEST_OPENCODE || "opencode"
const HAS_OPENCODE = spawnSync(OPENCODE, ["--version"], { encoding: "utf8" }).status === 0
export const skip = !HAS_OPENCODE ? "opencode binary not installed" : !existsSync(BUNDLE) ? "dist/vibeOS.js not built" : false
export const TRINITY = { cheap: { oc: "fake/cheap-m" }, medium: { oc: "fake/medium-m" }, brain: { oc: "fake/brain-m" } }
export const FAILURE = "The tests failed:\n/work/x_test.cpp:12: error: 'ability' was not declared in this scope\nmake: *** [Makefile:8: test] Error 1\nPlease fix the code."

export function rig(llm, mode, { env: extraEnv = {}, selection = {} } = {}) {
  const base = mkdtempSync(join(tmpdir(), "vibeos-real-oc-"))
  const proj = join(base, "proj"), home = join(base, "home"), vh = join(base, "vibe")
  for (const d of [proj, vh, join(home, ".config"), join(home, ".local/share")]) mkdirSync(d, { recursive: true })
  const config = {
    $schema: "https://opencode.ai/config.json",
    model: "fake/cheap-m",
    small_model: "fake/cheap-m",
    plugin: [BUNDLE],
    provider: { fake: { npm: "@ai-sdk/openai-compatible", name: "Fake", options: { baseURL: llm.url, apiKey: "x" }, models: { "cheap-m": { name: "cheap-m" }, "medium-m": { name: "medium-m" }, "brain-m": { name: "brain-m" } } } },
  }
  installVibeTierAgentsInConfig(config, { trinity: TRINITY })
  writeFileSync(join(proj, "opencode.json"), JSON.stringify(config, null, 2))
  writeFileSync(join(vh, "model-tiers.json"), JSON.stringify({ trinity: TRINITY, selection: { enabled: true, optimization_mode: mode, active_slot: "cheap", entry_slot: "cheap", slot_locked: false, axis_overrides: {}, setup_completed_at: "2026-11-01T00:00:00.000Z", ...selection } }))
  const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, ".config"), XDG_DATA_HOME: join(home, ".local/share"), XDG_CACHE_HOME: process.env.XDG_CACHE_HOME || join(process.env.HOME || home, ".cache"), VIBEOS_HOME: vh, VIBEOS_API_URL: "http://127.0.0.1:1", VIBEOS_MCP_PORT: "0", OPENCODE_DISABLE_AUTOUPDATE: "1" }
  for (const k of ["VIBEOS_ROUTER_ONLY", "VIBEOS_AGENT_GATE", "VIBEOS_CASCADE", "VIBEOS_TEST_CONTEXT", "VIBEOS_FAST_CI", "VIBEOS_UNINSTALLED_MARKER_DIR", "NODE_OPTIONS"]) delete env[k]
  Object.assign(env, extraEnv)
  const run = (args) => new Promise((done) => {
    const c = spawn(OPENCODE, args, { cwd: proj, env, stdio: ["ignore", "pipe", "pipe"] })
    let out = "", err = ""
    c.stdout.on("data", (d) => { out += d })
    c.stderr.on("data", (d) => { err += d })
    const t = setTimeout(() => c.kill("SIGKILL"), 120000)
    c.on("close", (status) => { clearTimeout(t); done({ status, out, err }) })
  })
  const turn = async (text, sid) => {
    const r = await run(["run", "--dir", proj, "--format", "json", "--agent", "vibe", ...(sid ? ["-s", sid] : []), text])
    let id = sid
    for (const l of r.out.split("\n")) { try { const j = JSON.parse(l); if (j.sessionID) id = j.sessionID } catch {} }
    assert.equal(r.status, 0, r.err.slice(-2000))
    return id
  }
  const assistantModels = async (sid) => {
    const r = await run(["export", sid])
    const json = JSON.parse(r.out.slice(r.out.indexOf("{")))
    return json.messages.filter((m) => m.info.role === "assistant").map((m) => m.info.modelID)
  }
  const serveTurn = async (text, { settleMs = 8000, timeoutMs = 180000 } = {}) => {
    const server = await startServer(OPENCODE, { cwd: proj, env })
    const call = async (path, init = {}) => (await fetch(server.url + path, { ...init, headers: { "x-opencode-directory": proj, "content-type": "application/json" } })).json()
    try {
      const session = await call("/session", { method: "POST", body: "{}" })
      await call(`/session/${session.id}/message`, { method: "POST", body: JSON.stringify({ agent: "vibe", parts: [{ type: "text", text }] }) })
      const t0 = Date.now()
      let quietSince = Date.now()
      while (Date.now() - t0 < timeoutMs) {
        await new Promise((d) => setTimeout(d, 1000))
        const busy = (await call("/session/status").catch(() => ({})))?.[session.id]?.type
        if (busy && busy !== "idle") quietSince = Date.now()
        else if (Date.now() - quietSince >= settleMs) break
      }
      return session.id
    } finally {
      server.stop()
    }
  }
  return { proj, vh, run, turn, serveTurn, assistantModels, cleanup: () => rmSync(base, { recursive: true, force: true }) }
}
