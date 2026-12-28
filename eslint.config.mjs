import obsidianmd from 'eslint-plugin-obsidianmd';
import tseslint from 'typescript-eslint';

export default tseslint.config(
	{ ignores: ['main.js', 'node_modules', 'tests', '*.mjs', '*.json'] },
	...obsidianmd.configs.recommended,
	{ files: ['src/**/*.ts'], languageOptions: { parser: tseslint.parser, parserOptions: { project: './tsconfig.json' } },
		// Also checked by the review of the Obsidian directory
		rules: { '@typescript-eslint/no-misused-promises': 'warn', '@typescript-eslint/unbound-method': 'warn' } },
);
