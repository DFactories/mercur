import { readdirSync, readFileSync } from "fs"
import { join } from "path"

// Turborepo reports every `turbo run` to telemetry.vercel.com, CI or not, and
// Bun its own usage, unless DO_NOT_TRACK is set; GitHub's runners do not set
// it. The workflows that run on dfactories/** build and publish what the
// project installs, so each sets it for the whole run.
const WORKFLOWS = join(__dirname, "../../../../../../.github/workflows")

const read = (file: string) => readFileSync(join(WORKFLOWS, file), "utf8")

const dfactoriesWorkflows = readdirSync(WORKFLOWS).filter(
  (file) => file.endsWith(".yml") && read(file).includes('"dfactories/**"')
)

describe("the fork's CI", () => {
  it("finds the workflows that run on dfactories/** branches", () => {
    expect(dfactoriesWorkflows).toEqual(
      expect.arrayContaining([
        "dfactories-publish.yml",
        "integration-tests.yml",
        "lint.yml",
      ])
    )
  })

  it.each(dfactoriesWorkflows)("%s runs turbo and bun with telemetry off", (file) => {
    expect(read(file)).toMatch(/^ {2}DO_NOT_TRACK: "1"$/m)
  })
})
