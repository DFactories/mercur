import Module from "module"
import { readFileSync } from "fs"
import { join, sep } from "path"

import { applyMercurPatches } from "../../index"
import { PATCHES } from "../../manifest"
import { parseUnifiedDiff } from "../../unified-diff"

type Compilable = { _compile(source: string, filename: string): unknown }

// The files applyMercurPatches loads: @medusajs/index's patched file is a
// migration the migrator requires by path, and a .d.ts is never compiled.
const targets = PATCHES.filter((entry) => entry.package !== "@medusajs/index").flatMap(
  (entry) =>
    parseUnifiedDiff(
      readFileSync(join(__dirname, "..", "..", "patches", entry.file), "utf8")
    )
      .filter((file) => file.path.endsWith(".js"))
      .map((file) => `${entry.package}/${file.path}`)
)

// Per patched file, every compile of it in load order: did it carry the patch?
const compiles: Record<string, boolean[]> = {}
const prototype = Module.prototype as unknown as Compilable
const compile = prototype._compile
prototype._compile = function (source: string, filename: string) {
  const normalized = filename.split(sep).join("/")
  const target = targets.find((path) => normalized.endsWith(path))
  if (target) {
    ;(compiles[target] ??= []).push(source.includes("MERCUR:"))
  }
  return compile.call(this, source, filename)
}

applyMercurPatches({ logger: { debug: () => {}, warn: () => {} } })

process.stdout.write(JSON.stringify({ targets, compiles }))
