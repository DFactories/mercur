import crypto from "crypto";
import fs from "fs/promises";
import os from "os";
import path from "path";

<<<<<<< HEAD
import shipped from "../../routes-manifest.json";
=======
import bundledManifest from "../../routes-manifest.json";
>>>>>>> origin/upstream/2.5.0-pin

const FETCH_TIMEOUT_MS = 5000;

export type RouteManifest = Record<string, string>;

function cacheFilePath(url: string): string {
    const hash = crypto.createHash("sha256").update(url).digest("hex").slice(0, 16);
    return path.join(os.tmpdir(), `mercur-routes-manifest-${hash}.json`);
}

/**
<<<<<<< HEAD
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
=======
 * Resolve the baseline Medusa + Mercur core route map. By default this is the
 * manifest bundled with the installed CLI, so the generated types match the
 * installed versions. `MERCUR_ROUTES_MANIFEST_URL` points it at a hosted
 * manifest instead; each successful fetch is cached to a temp file and the last
 * cached copy is used if a later fetch fails (e.g. no network).
>>>>>>> origin/upstream/2.5.0-pin
 */
export async function loadBaselineRoutes(): Promise<RouteManifest> {
    const url = process.env.MERCUR_ROUTES_MANIFEST_URL;
    if (!url) {
<<<<<<< HEAD
        return shipped;
    }
=======
        return { ...(bundledManifest as RouteManifest) };
    }

>>>>>>> origin/upstream/2.5.0-pin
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
