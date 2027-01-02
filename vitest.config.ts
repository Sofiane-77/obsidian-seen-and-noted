import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		// Only there for a test that never ends: a slow computer must not make one fail
		testTimeout: 120_000,
		hookTimeout: 120_000,
		// Each file stays apart from the others, in less time than with the usual way
		pool: 'vmThreads',
		// The package only holds types. A vi.mock('obsidian') in a test still comes first.
		alias: { obsidian: fileURLToPath(new URL('./tests/support/obsidian.ts', import.meta.url)) },
	},
});
