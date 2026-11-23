import crypto from "crypto";
import fs from "fs/promises";
import os from "os";
import path from "path";

import shipped from "../../routes-manifest.json";

const FETCH_TIMEOUT_MS = 5000;

export type RouteManifest = Record<string, string>;

function cacheFilePath(url: string): string {
    const hash = crypto.createHash("sha256").update(url).digest("hex").slice(0, 16);
    return path.join(os.tmpdir(), `mercur-routes-manifest-${hash}.json`);
}

/**
 * The baseline Medusa + Mercur core route map: the manifest this CLI was built
 * with (`routes-manifest` runs before every build).
 *
 * Upstream downloads the manifest of its own `canary` branch here on every
 * run. That describes another tree on another Medusa, so a project on this
 * fork got none of the fork's routes and Medusa routes under paths its Medusa
 * does not have (`@medusajs/medusa/api/admin/rbac/*` on 2.22.3, where they are
 * `api/rbac/*`), and its generated types changed whenever upstream pushed.
 *
 * `MERCUR_ROUTES_MANIFEST_URL` still fetches a hosted manifest; each successful
 * fetch is cached to a temp file and used when a later fetch fails.
 */
export async function loadBaselineRoutes(): Promise<RouteManifest> {
    const url = process.env.MERCUR_ROUTES_MANIFEST_URL;
    if (!url) {
        return shipped;
    }
    const cachePath = cacheFilePath(url);

    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(timeout);

        if (!res.ok) {
            throw new Error(`Request failed with status ${res.status}`);
        }

        const manifest = (await res.json()) as RouteManifest;
        await fs.writeFile(cachePath, JSON.stringify(manifest), "utf-8").catch(() => {});
        return manifest;
    } catch {
        try {
            return JSON.parse(await fs.readFile(cachePath, "utf-8")) as RouteManifest;
        } catch {
            throw new Error(
                `Failed to fetch the routes manifest from ${url} and no cached copy is available. ` +
                    `Connect to the network and re-run codegen.`
            );
        }
    }
}
