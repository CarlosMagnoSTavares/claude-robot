import { defineConfig } from 'vitest/config';
import { cloudflareTest } from '@cloudflare/vitest-plugin';

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: './wrangler.example.jsonc' },
      miniflare: { bindings: { DEVICE_TOKEN: 'test-device-token', USER_TOKEN: 'test-user-token' } },
    }),
  ],
});
