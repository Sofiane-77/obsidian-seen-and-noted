import { describe, expect, it, vi } from 'vitest';
import { fullExport } from '../src/modules/screen/domain/export';
import { importChanges, readImport } from '../src/modules/screen/domain/imports';
import { mergeTitles, newTitle } from '../src/modules/screen/domain/importedTitle';
import { mergeProperties } from '../src/modules/screen/domain/merge';
import { PROPERTIES, USUAL_ORDER } from '../src/modules/screen/domain/noteProperties';
import { parseSearch } from '../src/modules/screen/domain/search';
import { joinWarnings, readWarnings, WARNING_SUBJECTS, warningIn, warningName } from '../src/modules/screen/domain/warnings';
import { DEFAULT_SETTINGS } from '../src/modules/screen/settings';
import { media } from './helpers';

vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));

describe('content warnings', () => {
	it('are off until the user wants them', () => {
		expect(DEFAULT_SETTINGS).toMatchObject({ warnings: false, warningSubjects: [], warningsOpen: false });
	});

	it('are the same subject in both languages, whatever the accents and capitals', () => {
		expect(readWarnings(['mort d\'un animal', 'Animal death', 'SUICIDE'])).toEqual(['Animal death', 'Suicide']);
		expect(readWarnings('Scenes sanglantes, Clowns, clowns')).toEqual(['Gore', 'Clowns']);
		expect([readWarnings(undefined), readWarnings(''), readWarnings([null, 3])]).toEqual([[], [], ['3']]);
	});

	it('keep the words of the user, without the comma that would cut them', () => {
		expect(warningName('  Noyade,  au large ')).toBe('Noyade au large');
		expect(warningIn('Clowns', true)).toBe('Clowns');
		expect(warningIn('Animal death', true)).toBe('Mort d’un animal');
		expect(warningIn('Animal death', false)).toBe('Animal death');
		expect(joinWarnings(['Clowns'], ['', 'clowns', 'Gore'])).toEqual(['Clowns', 'Gore']);
	});

	it('have one name for each subject and a place in the notes', () => {
		const names = WARNING_SUBJECTS.flatMap(name => Array.from(new Set([name, warningIn(name, true)])));
		expect(new Set(names.map(name => name.toLowerCase())).size).toBe(names.length);
		expect(names.some(name => name.includes(','))).toBe(false);
		expect(names.every(name => WARNING_SUBJECTS.includes(warningName(name)))).toBe(true);
		expect(PROPERTIES.some(({ name }) => name === 'content_warnings') && USUAL_ORDER.includes('content_warnings')).toBe(true);
	});

	it('can be searched and left out', () => {
		const film = media({ content_warnings: ['Animal death'] });
		expect(['warning:animal', 'avertissement:"mort d\'un animal"', '-avertissement:suicide'].map(query => parseSearch(query)(film))).toEqual([true, true, true]);
		expect(['-warning:animal', 'warning:gore', 'animal'].map(query => parseSearch(query)(film))).toEqual([false, false, false]);
	});

	it('are all kept when two notes become one', () => {
		const { changes, differs } = mergeProperties({ Title: 'A', Type: 'Movie', content_warnings: ['Gore'] }, { Title: 'A', Type: 'Movie', content_warnings: ['Sursauts', 'gore'] });
		expect(changes['content_warnings']).toEqual(['Gore', 'Jump scares']);
		expect(differs).toEqual([]);
		expect(mergeProperties({ Title: 'A', content_warnings: ['Gore'] }, { Title: 'A' }).changes).not.toHaveProperty('content_warnings');
	});

	it('go through the export and come back', () => {
		const text = fullExport([{ media: media({ content_warnings: ['Gore', 'Clowns'] }), viewings: [] }, { media: media({}, 'B.md'), viewings: [] }]);
		expect(fullExport([{ media: media(), viewings: [] }])).not.toContain('Content warnings');
		const [title] = readImport([{ name: 'seen-and-noted.csv', text }]).titles;
		expect(title?.warnings).toEqual(['Gore', 'Clowns']);
		expect(importChanges({}, 'Movie', title!)['content_warnings']).toEqual(['Gore', 'Clowns']);
		expect(importChanges({ content_warnings: ['Clowns', 'Gore', 'Suicide'] }, 'Movie', title!)).not.toHaveProperty('content_warnings');
		expect(mergeTitles(newTitle({ title: 'A', warnings: ['Gore'] }), newTitle({ title: 'A' })).warnings).toEqual(['Gore']);
	});
});
