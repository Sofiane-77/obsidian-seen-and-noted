import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrast, hardToRead, isTheme, textOn, themeProblems, themeVariables, writeTheme, type Theme } from '../src/modules/screen/domain/theme';
import { THEMES } from '../themes';

const folder = new URL('../themes/', import.meta.url);
const files = readdirSync(folder).filter(name => name.endsWith('.json'));

// Read by the people who add a theme: the messages must be enough to fix it
describe('files of themes/', () => {
	it.each(files)('%s', file => {
		expect(file, 'lowercase letters, digits and dashes only').toMatch(/^[a-z0-9]+(-[a-z0-9]+)*\.json$/);
		const theme: unknown = JSON.parse(readFileSync(new URL(file, folder), 'utf8'));
		expect(themeProblems(theme), file).toEqual([]);
		expect((THEMES as Record<string, unknown>)[file.replace('.json', '')], `add ${file} to themes/index.ts`).toEqual(theme);
	});
	it('have names of their own', () => {
		expect(new Set(Object.values(THEMES).map(({ name }) => name.en.toLowerCase())).size).toBe(files.length);
		expect(['obsidian', 'custom'].some(name => name in THEMES)).toBe(false);
	});
});

it('measures contrast', () => {
	expect(contrast('#000000', '#ffffff')).toBeCloseTo(21);
	expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
	expect([textOn('#ffe066'), textOn('#a3182c')]).toEqual(['#000000', '#ffffff']);
});

it('explains what is wrong', () => {
	const good = structuredClone(THEMES.neon) as Theme;
	expect(themeProblems({ ...good, dark: { ...good.dark, muted: '#33304a' } })[0]).toMatch(/^dark: "muted" on "background" has a contrast of [\d.]+, it needs 4.5$/);
	expect(themeProblems({ ...good, author: '', light: { ...good.light, text: 'red', css: 'x' } })).toEqual(['"author" is missing', 'light.text must look like #1a2b3c', 'light.css is not known']);
	expect(themeProblems(null)).toHaveLength(1);
	expect([isTheme(good), isTheme(null), isTheme({ ...good, dark: {} }), isTheme({ ...good, light: { ...good.light, text: 'url(x)' } })]).toEqual([true, false, false, false]);
	expect(hardToRead(good)).toEqual([]);
	// What "Copy my theme" gives is a valid file
	expect(themeProblems(JSON.parse(writeTheme(good)))).toEqual([]);
	expect(themeVariables(good)).toMatchObject({ '--seen-and-noted-dark-stars': '#ffe066', '--seen-and-noted-dark-on-accent': '#000000' });
});
