// Node, and Jest from 30.5 on, give a require()d ES module with a default
// export a namespace marked `__esModule`, so CommonJS compiled by tsc (tslib's
// __importDefault) takes that default. Jest 30.4, the one bun.lock pins here,
// hands back the bare namespace: @graphql-codegen's CJS build then calls the
// namespace of the ESM-only auto-bind, and the index engine logs "Failed to
// generate the index entry points types: (0 , auto_bind_1.default) is not a
// function" at every boot. This adds the mark to the files it is mapped to.
// shortcut: only for jest-runtime < 30.5; drop it when bun.lock moves past that.
module.exports = {
  process: (sourceText) => ({
    code: `${sourceText}\nexport const __esModule = true\n`,
  }),
}
