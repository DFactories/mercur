import { afterEach, expect, test } from "bun:test";
import { existsSync } from "fs";
import { createRequire } from "module";
import path from "path";

import shipped from "../routes-manifest.json";
import { loadBaselineRoutes } from "../src/codegen/manifest";

const coreRoot = path.resolve(import.meta.dir, "..", "..", "core");
const realFetch = globalThis.fetch;

afterEach(() => {
    globalThis.fetch = realFetch;
    delete process.env.MERCUR_ROUTES_MANIFEST_URL;
});

test("the baseline is the manifest the CLI ships, read without a network call", async () => {
    let fetched = false;
    globalThis.fetch = (() => {
        fetched = true;
        return Promise.reject(new Error("offline"));
    }) as unknown as typeof fetch;
    delete process.env.MERCUR_ROUTES_MANIFEST_URL;

    const baseline = await loadBaselineRoutes();

    expect(fetched).toBe(false);
    expect(baseline).toEqual(shipped);
    // A route only this fork has: upstream's hosted manifest never had it.
    expect(baseline["/admin/offer-drafts"]).toContain("@mercurjs/core/api/");
});

// The hosted manifest named `@medusajs/medusa/api/admin/rbac/*`, which Medusa
// 2.22.3 does not have: a type import of a missing file is silently `any`.
test("every route of the shipped manifest points at a file that exists", () => {
    const medusaApi = path.join(
        path.dirname(
            createRequire(path.join(coreRoot, "package.json")).resolve(
                "@medusajs/medusa/package.json"
            )
        ),
        "dist",
        "api"
    );

    const missing = Object.values(shipped as Record<string, string>).filter(
        (importType) => {
            const [, pkg, file] =
                importType.match(
                    /^typeof import\("(@medusajs\/medusa|@mercurjs\/core)\/api\/(.+)"\)$/
                ) ?? [];
            if (!pkg) {
                return true;
            }
            return pkg === "@medusajs/medusa"
                ? !existsSync(path.join(medusaApi, `${file}.js`))
                : !existsSync(path.join(coreRoot, "src", "api", `${file}.ts`));
        }
    );

    expect(missing).toEqual([]);
});
