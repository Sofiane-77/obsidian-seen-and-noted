import { describe, expect, it } from 'vitest';
import { countSeenIn, nextInOrder, readGroups, readOrders, untilInOrder } from '../src/modules/screen/domain/episodeOrder';
import { parseSeen } from '../src/modules/screen/domain/episodes';
import { replaceChanges } from '../src/modules/screen/domain/health';
import { latinTitle } from '../src/modules/screen/domain/latinTitle';
import { newNoteProperties, refreshChanges, type TmdbDetails } from '../src/modules/screen/domain/properties';
import { parseSearch } from '../src/modules/screen/domain/search';
import { media } from './helpers';

const show = (alternatives: { iso_3166_1?: string; title: string; type?: string }[], details: Partial<TmdbDetails> = {}): TmdbDetails =>
	({ id: 1429, name: 'L’Attaque des Titans', original_name: '進撃の巨人', original_language: 'ja', alternative_titles: { results: alternatives }, ...details });
const ROMAJI = { iso_3166_1: 'JP', title: 'Shingeki no Kyojin', type: 'Romaji' };

describe('titles in our alphabet', () => {
	it('prefers the one labelled as such', () => {
		expect(latinTitle(show([{ iso_3166_1: 'JP', title: 'Titan', type: '' }, { iso_3166_1: 'US', title: 'AoT', type: '' }, ROMAJI]))).toBe('Shingeki no Kyojin');
	});
	it.each([
		['Shingeki no Kyojin', true], ['Kimetsu no Yaiba', true], ['Kimi no Na wa.', true], ['Boku no Hīrō Akademia', true], ['Sen to Chihiro no Kamikakushi', true],
		['Shinseiki Evangerion', true], ['Jujutsu Kaisen', true], ['Hokuto no Ken', true], ['Attack on Titan', false], ['Your Name.', false], ['Demon Slayer', false], ['Spirited Away', false], ['進撃', false], ['86', false],
	])('without a label, only takes what reads as Japanese: %s', (title, isTaken) => {
		expect(latinTitle(show([{ iso_3166_1: 'JP', title, type: '' }]))).toBe(isTaken ? title : '');
	});
	it('stays empty when it brings nothing', () => {
		expect(latinTitle(show([ROMAJI], { name: 'Shingeki No Kyojin' }))).toBe('');
		expect(latinTitle(show([ROMAJI], { original_name: 'Heat' }))).toBe('');
		expect(latinTitle(show([], { alternative_titles: undefined }))).toBe('');
		expect(latinTitle(show([{ iso_3166_1: 'KR', title: 'Gisaengchung', type: '' }], { original_language: 'ko', original_name: '기생충' }))).toBe('');
	});
	it('is written only when there is one, and is searchable', () => {
		const choices = { status: 'Watchlist', rating: null, watched: [] };
		const properties = newNoteProperties('Series', show([ROMAJI]), choices, 'fr-FR', 'FR');
		expect(properties['latin_title']).toBe('Shingeki no Kyojin');
		expect('latin_title' in newNoteProperties('Series', show([]), choices, 'fr-FR', 'FR')).toBe(false);
		expect(parseSearch('kyojin')(media(properties))).toBe(true);
	});
	it('never erases it, unless the title was wrong', () => {
		const options = { language: 'fr-FR', country: 'FR', translateTitle: true };
		expect('latin_title' in refreshChanges({ latin_title: 'Mine' }, 'Series', show([]), options)).toBe(false);
		expect(replaceChanges({ latin_title: 'Old' }, media(), show([]), 'fr-FR', 'FR')['latin_title']).toBe('');
		expect('latin_title' in replaceChanges({}, media(), show([]), 'fr-FR', 'FR')).toBe(false);
	});
});

describe('other orders of episodes', () => {
	const episode = (season_number: number, episode_number: number, order: number) => ({ season_number, episode_number, order, name: `S${season_number}E${episode_number}`, air_date: '2020-01-01' });
	const groups = readGroups([
		{ id: 'sp', name: 'Specials', order: 0, episodes: [episode(0, 1, 0)] },
		{ id: 'b', name: 'Second', order: 2, episodes: [episode(1, 3, 1), episode(2, 1, 2), episode(0, 2, 0)] },
		{ id: 'a', name: 'First', order: 1, episodes: [episode(1, 2, 1), episode(1, 1, 0)] },
		{ id: 'empty', order: 3 },
	]);
	const names = (episodes: { name: string }[]) => episodes.map(({ name }) => name);

	it('follows the order of TMDB, specials last', () => {
		expect(groups.map(({ id, episodes }) => [id, names(episodes)])).toEqual([['a', ['S1E1', 'S1E2']], ['b', ['S0E2', 'S1E3', 'S2E1']], ['sp', ['S0E1']]]);
	});
	it('counts and goes on with the usual numbers', () => {
		const seen = parseSeen(['S1E1-2']);
		expect(groups.map(({ episodes }) => countSeenIn(episodes, seen))).toEqual([2, 0, 0]);
		expect(nextInOrder(groups, seen)).toMatchObject({ episode: { name: 'S1E3' }, group: { id: 'b' } });
		expect(nextInOrder(groups, parseSeen(['S1E1-3', 'S2E1']))).toBeNull();
	});
	it('marks up to an episode, without the specials', () => {
		const until = groups[1]?.episodes[1];
		expect(until && names(untilInOrder(groups, until))).toEqual(['S1E1', 'S1E2', 'S1E3']);
	});
	it('ignores empty orders', () => {
		expect(readOrders([{ id: 'x', name: 'Arcs', type: 5, group_count: 3, episode_count: 40 }, { id: 'y', name: 'Empty', group_count: 0, episode_count: 0 }])).toEqual([{ id: 'x', name: 'Arcs', type: 5 }]);
		expect(readOrders(undefined)).toEqual([]);
	});
});
