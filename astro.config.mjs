// @ts-check
import { defineConfig } from "astro/config";

/**
 * Lab pages (/blob, /lab) are served by `astro dev` only and never built,
 * like blob.html and lab.html with the previous Vite setup.
 * @type {import("astro").AstroIntegration}
 */
const devPages = {
  name: "dev-pages",
  hooks: {
    "astro:config:setup": ({ command, injectRoute }) => {
      if (command !== "dev") return;

      injectRoute({
        pattern: "/blob",
        entrypoint: "./src/dev-pages/blob.astro",
      });
      injectRoute({
        pattern: "/lab",
        entrypoint: "./src/dev-pages/lab.astro",
      });
    },
  },
};

export default defineConfig({
  site: "https://theogil.cool",
  integrations: [devPages],
});
