// SPDX-License-Identifier: MIT
function parse(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v).trim())
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

function cmp(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i]
  return 0
}

export function releaseBase(pkgVersion, tags = []) {
  let best = parse(pkgVersion)
  for (const t of tags) {
    const p = parse(t)
    if (p && (!best || cmp(p, best) > 0)) best = p
  }
  return best ? best.join(".") : pkgVersion
}

export function semverBump(ver, type) {
  const [major, minor, patch] = ver.split(".").map(Number)
  if (type === "major") return `${major + 1}.0.0`
  if (type === "minor") return `${major}.${minor + 1}.0`
  return `${major}.${minor}.${patch + 1}`
}

export function nextReleaseVersion(pkgVersion, tags, type) {
  const next = semverBump(releaseBase(pkgVersion, tags), type)
  return new Set(tags.map((t) => String(t).trim().replace(/^v/, ""))).has(next) ? nextReleaseVersion(next, tags, type) : next
}
