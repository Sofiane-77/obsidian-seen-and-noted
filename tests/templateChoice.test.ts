import { expect, it, vi } from 'vitest';
import { isCopied } from '../src/modules/screen/domain/settingsFile';
import { en, fr } from '../src/modules/screen/i18n';
import { isTemplate, templateFor } from '../src/modules/screen/domain/template';

const both = { templatePath: 'Movie.md', hasShowTemplate: true, showTemplatePath: 'Show.md' };

vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));

it('gives shows their own content only when asked', () => {
	expect(templateFor(both, 'Movie')).toBe('Movie.md');
	expect(templateFor(both, 'Series')).toBe('Show.md');
	expect(templateFor({ ...both, hasShowTemplate: false }, 'Series')).toBe('Movie.md');
	expect(templateFor({ ...both, showTemplatePath: '' }, 'Series')).toBe('');
	expect(templateFor({ ...both, templatePath: '' }, 'Series')).toBe('Show.md');
});

it('never takes a template for a title', () => {
	expect(['Movie.md', 'Show.md', 'Heat.md', ''].map(path => isTemplate(both, path))).toEqual([true, true, false, false]);
	expect(isTemplate({ templatePath: '', hasShowTemplate: false, showTemplatePath: '' }, '')).toBe(false);
});

it('leaves the paths of a vault out of the settings file', () => {
	expect(['templatePath', 'hasShowTemplate', 'showTemplatePath'].some(isCopied)).toBe(false);
});

it('gives shows an example that is a real note, with the list of episodes', () => {
	for (const text of [en.showTemplateExample, fr.showTemplateExample]) {
		expect(text.startsWith('---\ncssclasses:\n')).toBe(true);
		expect(text).toContain('\n```seen-and-noted\nshow: episodes\n```\n');
	}
});
