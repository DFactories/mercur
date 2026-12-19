import { realpathSync } from "fs"
import { dirname, join } from "path"
import pkgDir from "pkg-dir"

import { readPatchedFiles } from "../apply-patch"
import { PATCHES } from "../manifest"
import { isWithinRange } from "../version"

const REPO_ROOT = join(__dirname, "..", "..", "..", "..", "..")
const PATCH_DIR = join(__dirname, "..", "patches")

// The apps that boot `@mercurjs/core`. Boot refuses a patch whose range misses
// the copy the app resolves, so a Medusa bump that leaves a range behind breaks
// every server start; this turns that into a unit failure first.
const HOSTS = ["apps/api", "integration-tests"]

function packageDirFrom(base: string, packageName: string): string | null {
  try {
    const dir = pkgDir.sync(dirname(require.resolve(packageName, { paths: [base] })))
    return dir ? realpathSync(dir) : null
  } catch {
    return null
  }
}

// @medusajs/index is @medusajs/medusa's dependency, not the app's: the
// migrator loads the copy @medusajs/medusa resolves.
function resolvedCopy(host: string, packageName: string): string | null {
  const base = join(REPO_ROOT, host)
  const direct = packageDirFrom(base, packageName)
  if (direct) return direct

  const medusa = packageDirFrom(base, "@medusajs/medusa")
  return medusa ? packageDirFrom(medusa, packageName) : null
}

function versionOf(dir: string): string {
  return (require(join(dir, "package.json")) as { version: string }).version
}

describe("patches against the copies the apps resolve", () => {
  describe.each(HOSTS)("%s", (host) => {
    it.each(PATCHES.map((entry) => [entry.file, entry] as const))(
      "%s is in range and applies",
      (_file, entry) => {
        const dir = resolvedCopy(host, entry.package)
        expect(dir).not.toBeNull()

        const version = versionOf(dir as string)
        expect({ version, inRange: isWithinRange(version, entry.compatible) }).toEqual({
          version,
          inRange: true,
        })
        expect(readPatchedFiles(dir as string, join(PATCH_DIR, entry.file))).not.toBeNull()
      }
    )
  })
})
