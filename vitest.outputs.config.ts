import { defineConfig } from 'vitest/config'

export default defineConfig({ test: { include: ['test/outputs/**/*.test.ts'], testTimeout: 120_000, hookTimeout: 120_000, maxConcurrency: 8, fileParallelism: true } })
