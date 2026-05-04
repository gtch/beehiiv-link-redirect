// @ts-check
import { defineConfig, envField } from 'astro/config';

// https://astro.build/config
export default defineConfig({
  env: {
    schema: {
      EMAIL_ID_START: envField.number({
        context: "server",
        access: "public",
        optional: true,
        default: 6129,
        min: 1,
        int: true,
      }),
      REMOVE_BHLID: envField.boolean({
        context: "server",
        access: "public",
        optional: true,
        default: true,
      }),
    },
  },
});
