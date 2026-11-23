// What `require("@medusajs/telemetry")` gives every spec (moduleNameMapper in
// jest.config.js). The real module rewrites ~/.config/medusa/config.json from
// every spec file through configstore, whose exit hooks pile up on the process
// until Node prints a MaxListenersExceededWarning, and its track() (the CLI
// reporter's panic calls it) queues an event there and, while that file says
// telemetry is enabled, forks a sender 10 s later that posts the queue to
// Medusa. Nothing under test reads it.
const noop = () => {}

module.exports = {
  track: noop,
  trackFeatureFlag: noop,
  trackInstallation: noop,
  setTelemetryEnabled: noop,
}
