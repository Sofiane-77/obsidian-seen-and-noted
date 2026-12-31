import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		// The package only holds types. A vi.mock('obsidian') in a test still comes first.
		alias: { obsidian: fileURLToPath(new URL('./tests/support/obsidian.ts', import.meta.url)) },
	},
});
