// Preloaded into packages/core's Vitest workers (vitest.config.mts). Vitest
// leaves @medusajs/framework to Node's own require, which no Vitest alias
// reaches, and its logger loads Medusa's telemetry: a worker then forked the
// sender at exit. Here Node resolves it to the stand-in the Jest runs get.
const Module = require("module")

const stub = require.resolve("./no-telemetry.js")
const resolveFilename = Module._resolveFilename

Module._resolveFilename = function (request, ...rest) {
  return request === "@medusajs/telemetry"
    ? stub
    : resolveFilename.call(this, request, ...rest)
}
