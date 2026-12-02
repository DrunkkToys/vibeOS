// SPDX-License-Identifier: MIT
import test from "node:test"
import assert from "node:assert/strict"
import { nextReleaseVersion, releaseBase } from "../scripts/lib/release-version.mjs"

test("a release tag already pushed past package.json is the base for the next bump", () => {
  assert.equal(nextReleaseVersion("0.28.1", ["v0.28.0", "v0.28.1", "v0.28.2"], "patch"), "0.28.3")
})

test("with no newer tag the bump starts from package.json", () => {
  assert.equal(nextReleaseVersion("0.28.1", ["v0.28.0", "v0.28.1"], "patch"), "0.28.2")
  assert.equal(nextReleaseVersion("0.28.1", [], "minor"), "0.29.0")
})

test("non-semver tags are ignored and the result never collides with a tag", () => {
  assert.equal(releaseBase("0.28.1", ["latest", "v0.27.9", "nightly-1"]), "0.28.1")
  assert.equal(nextReleaseVersion("0.28.1", ["v0.28.2", "v0.29.0"], "minor"), "0.30.0")
})
