import { execFileSync } from "child_process"
import { join } from "path"

// Jest resolves modules through its own registry and never reaches Node's
// loader, which is where the patches live at runtime, so this runs in a real
// process, the way `medusa start` loads them from `withMercur()`.
const CORE_ROOT = join(__dirname, "..", "..", "..")

function run(fixture: string): {
  targets: string[]
  compiles: Record<string, boolean[]>
} {
  // The loader skips its reload under Jest and recognises Jest by this
  // variable; the child is a real process and must not inherit it.
  const { JEST_WORKER_ID: _jest, ...env } = process.env
  const output = execFileSync(
    process.execPath,
    [require.resolve("tsx/cli"), join(__dirname, "fixtures", fixture)],
    { cwd: CORE_ROOT, encoding: "utf8", env }
  )
  return JSON.parse(output.trim().split("\n").pop()!)
}

describe("patch load order", () => {
  // A file compiled once unpatched stays unpatched wherever it was composed:
  // the reload that follows re-registers a workflow by its id, but a step's
  // handler is captured by every workflow composed around it, so a patched
  // step loaded second never runs.
  it("compiles every patched file from its patched source the first time it loads", () => {
    const { targets, compiles } = run("first-compile.ts")

    expect(compiles).toEqual(
      Object.fromEntries(targets.map((target) => [target, [true]]))
    )
  })
})
