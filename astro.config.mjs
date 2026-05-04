// @ts-check
import { defineConfig, envField } from 'astro/config';

// https://astro.build/config
export default defineConfig({
  env: {
    schema: {
      REMOVE_BHLID: envField.boolean({
        context: "server",
        access: "public",
        optional: true,
        default: true,
      }),
      TRACKING_URL_PREFIX: envField.string({
        context: "server",
        access: "public",
        optional: true,
        default: "https://link.mail.example.com",
      }),
    },
  },
});
