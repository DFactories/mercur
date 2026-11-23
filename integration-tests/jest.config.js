const path = require("path")

const { loadEnv } = require("@medusajs/framework/utils")
loadEnv("test", process.cwd())

module.exports = {
  transform: {
    // Mercur patches shipped core-flows cart, order and payment files and the
    // order module's repository utils. Jest never
    // consults Node's module hooks, so without this the patches are inert under
    // test and the suite silently exercises unpatched code.
    "node_modules[\\\\/].*(core-flows[\\\\/]dist[\\\\/](cart|order|payment)|order[\\\\/]dist[\\\\/]utils)[\\\\/].*\\.js$":
      "@mercurjs/core/patches/jest-transformer",
    // ESM-only, require()d by @graphql-codegen's CJS build when the index
    // engine writes its types at boot.
    "node_modules[\\\\/]auto-bind[\\\\/].*\\.js$": path.join(
      __dirname,
      "esm-interop-transformer.js"
    ),
    "^.+\\.[jt]s$": [
      // Resolved here, not by name: the `unit` run is rooted at the repo, and
      // bun's isolated linker keeps @swc/jest out of the root node_modules.
      require.resolve("@swc/jest"),
      {
        jsc: {
          parser: { syntax: "typescript", decorators: true },
          target: "es2021",
        },
      },
    ],
  },
  testEnvironment: "node",
  // Everything in node_modules is left untransformed except the core-flows cart,
  // order and payment files the patches target, the ESM-only htmlparser2
  // chain that sanitize-html require()s (Jest can't load ESM through require),
  // and auto-bind (above).
  transformIgnorePatterns: [
    "/node_modules/(?!.*(core-flows[\\\\/]dist[\\\\/](cart|order|payment)|order[\\\\/]dist[\\\\/]utils)[\\\\/]|(?:.*[\\\\/])?(htmlparser2|domhandler|domutils|domelementtype|dom-serializer|entities)[\\\\/]dist[\\\\/]|(?:.*[\\\\/])?auto-bind[\\\\/])",
  ],
  moduleFileExtensions: ["js", "ts", "json"],
  moduleNameMapper: {
    "^@medusajs/telemetry$": path.join(__dirname, "no-telemetry.js"),
  },
  modulePathIgnorePatterns: ["dist/"],
  setupFiles: [path.join(__dirname, "setup.js")],
  // Balance `--shard` partitions by estimated duration instead of file count
  // so heavy specs don't cluster in one shard and blow the job timeout.
  testSequencer: path.join(__dirname, "test-sequencer.js"),
}

if (process.env.TEST_TYPE === "integration:http") {
  module.exports.testMatch = ["**/http/**/*.spec.[jt]s"]
  // The meilisearch specs exercise routes/modules that ship in the
  // `@mercurjs/registry` block, which is only wired into the test app when
  // MEILISEARCH_HOST is set (see the dedicated test:integration:meilisearch
  // script). Without it the routes 404, so skip them in the default HTTP run.
  if (!process.env.MEILISEARCH_HOST) {
    module.exports.testPathIgnorePatterns = ["/node_modules/", "/http/meilisearch/"]
  }
} else if (process.env.TEST_TYPE === "integration:modules") {
  module.exports.testMatch = ["**/src/modules/*/__tests__/**/*.[jt]s"]
} else if (process.env.TEST_TYPE === "unit") {
  // Unit specs live next to the source they cover, in the workspace packages
  // rather than here, so the run is rooted at the repo.
  module.exports.rootDir = path.join(__dirname, "..")
  module.exports.testMatch = [
    "**/packages/core/src/**/__tests__/**/*.unit.spec.[jt]s",
  ]
  // Upstream's codegen spec (#1619) spies on module exports with jest.spyOn.
  // Under the @swc/jest transform above exports are non-configurable getters,
  // so it fails with "Cannot redefine property" on any machine; upstream's CI
  // does not run the unit suite. Out of the run until it is rewritten on
  // jest.mock upstream.
  module.exports.testPathIgnorePatterns = [
    "/node_modules/",
    "/modules/codegen/services/__tests__/codegen-module-service\\.unit\\.spec\\.ts$",
  ]
}