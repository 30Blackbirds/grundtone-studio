import { defineConfig } from 'vitest/config'
import { version } from './package.json' with { type: 'json' }

export default defineConfig({
  define: { __VERSION__: JSON.stringify(version) },
  test: {
    environment: 'happy-dom',
    include: ['src/**/*.test.ts'],
    coverage: {
      reporter: ['text', 'html'],
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts'],
    },
  },
})
