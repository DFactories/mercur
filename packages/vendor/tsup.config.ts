import { defineConfig } from "tsup";

export default defineConfig({
  clean: true,
  dts: true,
  entry: ["src/index.ts", "src/index.css", 'src/pages/index.ts', 'src/inputs.ts'],
  format: ["esm"],
<<<<<<< HEAD
  external: ["react", "react-dom", "react-router-dom", "virtual:mercur/config", "virtual:mercur/routes", "virtual:mercur/components", "virtual:mercur/menu-items", "virtual:mercur/i18n", "virtual:mercur/widgets", "virtual:mercur/navigation", "virtual:mercur/custom-fields", "virtual:mercur/layouts", "virtual:mercur/preferences"],
=======
  // Kept external so the host app bundles Medusa's fonts; Tailwind would inline it
  // and lose the relative font URLs.
  banner: { css: '@import "@medusajs/dashboard/css";' },
  external: ["react", "react-dom", "react-router-dom", "virtual:mercur/config", "virtual:mercur/routes", "virtual:mercur/menu-items", "virtual:mercur/i18n", "virtual:mercur/widgets", "virtual:mercur/navigation", "virtual:mercur/custom-fields", "virtual:mercur/layouts", "virtual:mercur/preferences"],
>>>>>>> origin/upstream/2.5.0-pin
});
