import { execFileSync } from "child_process"
<<<<<<< HEAD
import { existsSync, mkdtempSync, rmSync } from "fs"
import { tmpdir } from "os"
import { join } from "path"

// Jest resolves modules through its own registry and never reaches Node's
// loader, which is where the patches live, so each case runs in a real process.
const CORE_ROOT = join(__dirname, "..", "..", "..")
// Out of Jest's reach as well, so the child preloads the specs' stand-in for
// Medusa's telemetry.
const NO_TELEMETRY = join(
  CORE_ROOT,
  "..",
  "..",
  "integration-tests",
  "no-telemetry-require.cjs"
)

function execute(fixture: string, env: NodeJS.ProcessEnv = {}): string {
  // The fork's loader does not reload patch targets under Jest and recognises
  // Jest by this variable. The child is a real process and must not inherit it.
  const { JEST_WORKER_ID: _jest, ...parentEnv } = process.env
  return execFileSync(
    process.execPath,
    [require.resolve("tsx/cli"), join(__dirname, "fixtures", fixture)],
    {
      cwd: CORE_ROOT,
      encoding: "utf8",
      env: {
        ...parentEnv,
        NODE_ENV: "test",
        NODE_OPTIONS: `${parentEnv.NODE_OPTIONS ?? ""} --require=${NO_TELEMETRY}`,
        ...env,
      },
    }
  )
}

function run(fixture: string): unknown {
  // With LOG_LEVEL=debug each applied patch is logged to stdout ahead of the result.
  return JSON.parse(execute(fixture).trim().split("\n").pop()!)
}

describe("patch load order", () => {
  it("patches core-flows as a side effect of importing @mercurjs/core", () => {
    expect(run("core-imported-first.ts")).toEqual(["function", "function"])
  })

  it("reaches the package index when core-flows was loaded before patching", () => {
    expect(run("core-flows-first.ts")).toEqual({
      before: ["undefined", "undefined"],
      after: ["function", "function"],
    })
  })

  it("logs applied patches at debug, out of the default console output", () => {
    expect(execute("core-imported-first.ts", { LOG_LEVEL: "http" })).not.toContain(
      "Applied patch"
    )
    expect(execute("core-imported-first.ts", { LOG_LEVEL: "debug" })).toContain(
      "Applied patch"
    )
  })

  it("exposes fulfillmentDelivered on the workflow exported from @mercurjs/core/workflows", () => {
    expect(run("workflows-entry.ts")).toEqual("function")
  })

  // The real module writes medusa/config.json there as it loads, prints its
  // analytics notice when the file is new (the last line `run` parses), and
  // forks its sender at exit while the file says telemetry is enabled.
  it("leaves Medusa's telemetry out of the child", () => {
    const config = mkdtempSync(join(tmpdir(), "load-order-config-"))
    try {
      execute("core-imported-first.ts", { XDG_CONFIG_HOME: config })
      expect(existsSync(join(config, "medusa"))).toBe(false)
    } finally {
      rmSync(config, { recursive: true, force: true })
    }
=======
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
>>>>>>> origin/dfactories/2.3.1
  })
})
