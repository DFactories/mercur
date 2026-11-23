import { readFileSync } from "fs"
import { join } from "path"
import { runInNewContext } from "vm"

import { process as transform } from "../jest-transformer"
import { PATCHES } from "../manifest"
import { resolvePackageCopies } from "../resolve-package-dirs"
import { isWithinRange } from "../version"

// The SQL the migration hands Postgres, from the shipped JavaScript itself:
// what `\_` means inside its template literal is the whole bug.
async function upSql(source: string): Promise<string> {
    const context = {
        exports: {} as Record<string, any>,
        require: () => ({
            Migration: class {
                queries: string[] = []
                addSql(sql: string) {
                    this.queries.push(sql)
                }
            },
        }),
    }
    runInNewContext(source, context)
    const migration = new context.exports.Migration20250515161913()
    await migration.up()
    return migration.queries.join("\n")
}

describe("@medusajs/index migration patch", () => {
    const entry = PATCHES.find((patch) => patch.package === "@medusajs/index")!
    const copy = resolvePackageCopies(entry.package).find(
        (candidate) =>
            candidate.version && isWithinRange(candidate.version, entry.compatible)
    )!
    const file = join(copy.dir, "dist/migrations/Migration20250515161913.js")

    it("drops only the index's own cat_ tables", async () => {
        const shipped = readFileSync(file, "utf8")

        // Postgres reads `_` as any character: category_… matched.
        expect(await upSql(shipped)).toContain("tablename LIKE 'cat_%'")
        // `\_` is a literal underscore to LIKE.
        expect(await upSql(transform(shipped, file).code)).toContain(
            "tablename LIKE 'cat\\_%'"
        )
    })
})
