import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: [
      'fixtures/demo-template/base/tests/**/*.test.ts',
      'apps/**/*.test.ts',
      'packages/**/*.test.ts',
      'tools/**/*.test.ts',
    ],
    passWithNoTests: false,
    testTimeout: 5_000,
  },
})
