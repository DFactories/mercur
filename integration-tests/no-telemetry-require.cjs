// Preloaded where Node's own require loads @medusajs/framework, out of reach of
// Jest's moduleNameMapper and Vitest's aliases: packages/core's Vitest workers
// (vitest.config.mts) and the children of the patch load-order spec. The
// framework's logger loads Medusa's telemetry, which forked its sender at exit
// there; here Node resolves it to the stand-in the Jest runs get.
const Module = require("module")

const stub = require.resolve("./no-telemetry.js")
const resolveFilename = Module._resolveFilename

Module._resolveFilename = function (request, ...rest) {
  return request === "@medusajs/telemetry"
    ? stub
    : resolveFilename.call(this, request, ...rest)
}
