import fs from "fs"
import os from "os"
import path from "path"
import { afterEach, expect, test } from "vitest"
import { createServer } from "vite"
import { mercurDashboardPlugin } from "../plugin"
import { RESOLVED_CONFIG_MODULE } from "../constants"
import type { MercurConfig } from "../types"

const roots: string[] = []
const originalEnv = {
  MERCUR_DISABLE_TELEMETRY: process.env.MERCUR_DISABLE_TELEMETRY,
  DO_NOT_TRACK: process.env.DO_NOT_TRACK,
}

/** Reads the configuration delivered to dashboard components by the plugin. */
const dashboardConfig = async (
  options: Partial<MercurConfig> = {},
  medusaConfigContent = "module.exports = {}",
) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dashboard-config-"))
  roots.push(root)
  fs.mkdirSync(path.join(root, "src"))
  fs.writeFileSync(path.join(root, "medusa-config.cjs"), medusaConfigContent)
  const server = await createServer({
    root,
    configFile: false,
    mode: "production",
    plugins: [mercurDashboardPlugin({ medusaConfigPath: "medusa-config.cjs", ...options })],
    server: { middlewareMode: true },
  })
  try {
    const source = await server.environments.client.pluginContainer.load(RESOLVED_CONFIG_MODULE)
    const code = typeof source === "string" ? source : source?.code
    if (!code) throw new Error("Expected dashboard configuration module")
    return JSON.parse(code.replace(/^export default /, "")) as MercurConfig
  } finally {
    await server.close()
  }
}

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
})

test("unconfigured uploads retain the built-in image formats", async () => {
  expect((await dashboardConfig()).imageFormats).toEqual({
    "image/jpeg": [".jpeg"],
    "image/png": [".png"],
    "image/webp": [".webp"],
    "image/heic": [".heic"],
  })
})

test("the host selects MIME types and their displayed extensions together", async () => {
  expect((await dashboardConfig({ imageFormats: { "image/png": [".png"] } })).imageFormats).toEqual({
    "image/png": [".png"],
  })
})

test("topbar actions default to enabled when telemetry is enabled", async () => {
  delete process.env.MERCUR_DISABLE_TELEMETRY
  delete process.env.DO_NOT_TRACK
  expect((await dashboardConfig()).topbar).toEqual({ feedback: true, version: true })
})

test("topbar options can hide feedback and version individually", async () => {
  delete process.env.MERCUR_DISABLE_TELEMETRY
  delete process.env.DO_NOT_TRACK
  expect((await dashboardConfig({ topbar: { feedback: false } })).topbar).toEqual({
    feedback: false,
    version: true,
  })
  expect((await dashboardConfig({ topbar: { version: false } })).topbar).toEqual({
    feedback: true,
    version: false,
  })
})

test("disabling telemetry in medusa-config hides the topbar feedback button by default", async () => {
  delete process.env.MERCUR_DISABLE_TELEMETRY
  delete process.env.DO_NOT_TRACK
  const medusaConfig = "module.exports = { projectConfig: { mercur: { telemetry: false } } }"
  expect((await dashboardConfig({}, medusaConfig)).topbar).toEqual({
    feedback: false,
    version: true,
  })
  expect((await dashboardConfig({ topbar: { feedback: true } }, medusaConfig)).topbar).toEqual({
    feedback: true,
    version: true,
  })
})

test("MERCUR_DISABLE_TELEMETRY and DO_NOT_TRACK hide the topbar feedback button by default", async () => {
  process.env.MERCUR_DISABLE_TELEMETRY = "true"
  expect((await dashboardConfig()).topbar).toEqual({ feedback: false, version: true })
  expect((await dashboardConfig({ topbar: { feedback: true } })).topbar).toEqual({
    feedback: true,
    version: true,
  })

  delete process.env.MERCUR_DISABLE_TELEMETRY
  process.env.DO_NOT_TRACK = "1"
  expect((await dashboardConfig()).topbar).toEqual({ feedback: false, version: true })
})

test("the attribute features added in 2.5.0 stay off unless the host turns them on", async () => {
  expect((await dashboardConfig()).attributes).toEqual({
    variantLevel: false,
    dateType: false,
    valuePattern: false,
  })
  expect((await dashboardConfig({ attributes: { dateType: true } })).attributes).toEqual({
    variantLevel: false,
    dateType: true,
    valuePattern: false,
  })
})

test("the offer conditions and lead time added in 2.5.0 stay off unless the host turns them on", async () => {
  expect((await dashboardConfig()).offers).toEqual({
    conditions: false,
    leadtime: false,
    regionalPrices: false,
  })
  expect((await dashboardConfig({ offers: { leadtime: true } })).offers).toEqual({
    conditions: false,
    leadtime: true,
    regionalPrices: false,
  })
})
