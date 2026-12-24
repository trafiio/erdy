import { configDefaults, defineConfig } from 'vitest/config'

// test/outputs runs real tools and is slower: npm run test:outputs
export default defineConfig({ test: { exclude: [...configDefaults.exclude, 'test/outputs/**'] } })
