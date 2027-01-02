import { describe, expect, it, vi } from 'vitest';
import { readImport } from '../src/modules/screen/domain/imports';
import { type ImportedTitle } from '../src/modules/screen/domain/importedTitle';
import { episodeKeys, toCount } from '../src/modules/screen/domain/netflix';
import { addMatch, matchTitles, type Match } from '../src/modules/screen/services/importer';
import type { ScreenModule } from '../src/modules/screen/module';
import { plainUtc, utc } from './support/clock';

vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));

// The older file writes "3/20/13 12:17", in universal time
const start = (local: string) => utc(local).replace(/^..(\d\d)-0?(\d+)-0?(\d+)T(\d\d:\d\d).*$/, '$2/$3/$1 $4');

const history = (...titles: string[]) => readImport([{ name: 'NetflixViewingHistory.csv', text: `Title,Date\n${titles.map(title => `"${title}","7/4/26"`).join('\n')}` }]).titles;

describe('history', () => {
	it('counts', () => {
		expect(['2', 'II', 'two', 'Dix', 'xx'].map(toCount)).toEqual([2, 2, 2, 10, null]);
	});
	it('reads the seasons written in every way', () => {
		expect(history('The OA: Part I: Chapter 4: Away', 'Sabrina: Part 1: Chapter One: October Country', 'Teach You a Lesson: Limited Series: Episode 10', 'Bodyguard: Episode 4', ': Episode 1')).toMatchObject([
			{ type: 'Series', title: 'The OA', episodeNames: [{ season: 1, name: 'Chapter 4: Away' }] },
			{ title: 'Sabrina', episodeNames: [{ season: 1, name: 'Chapter One: October Country' }] },
			{ title: 'Teach You a Lesson', episodes: [{ season: 1, number: 10 }] },
			{ type: 'Series', title: 'Bodyguard', episodes: [{ season: 1, number: 4 }] },
		]);
	});
	it('finds where the name of the show ends', () => {
		const shows = (...titles: string[]) => history(...titles).map(({ maybeEpisode }) => maybeEpisode?.show);
		expect(shows('Sean Combs: The Reckoning: Blink Again', 'Sean Combs: The Reckoning: Official Girl')).toEqual(['Sean Combs: The Reckoning', 'Sean Combs: The Reckoning']);
		expect(shows('Boots: Bullseye', 'Boots: One: Two')).toEqual(['Boots', 'Boots']);
		expect(shows('Stranger Things: Chapter One: The Vanishing')).toEqual(['Stranger Things']);
		expect(history('Heat')).toMatchObject([{ type: 'Movie', maybeEpisode: null }]);
	});
	it('a film and a show with the same name stay apart', () => {
		expect(history('Fargo', 'Fargo: Season 1: Episode 2')).toMatchObject([{ type: 'Movie', viewings: [{ date: '2026-07-04' }] }, { type: 'Series' }]);
	});
	it('reads the older file, with numbers and short dates', () => {
		const { titles } = readImport([{ name: 'ViewingActivity.csv', text: `Profile Name,Start Time,Duration,Attributes,Title,Supplemental Video Type\nCharlie,${start('2013-03-20T12:17')},0:44:05,,Star Trek: Deep Space Nine: Season 5: Empok Nor (Episode 24),\nCharlie,${start('2013-03-19T12:20')},0:48:14,,The Invisible War,\nCharlie,${start('2013-03-15T12:01')},0:28:35,,The Office (U.S.): Season 3: Women"s Appreciation (Episode 21),` }]);
		expect(titles).toMatchObject([
			{ title: 'Star Trek: Deep Space Nine', episodes: [{ season: 5, number: 24 }], markedOn: '2013-03-20' },
			{ type: 'Movie', viewings: [{ date: '2013-03-19' }] }, { title: 'The Office (U.S.)', episodes: [{ season: 3, number: 21 }] },
		]);
	});
	it('knows a part written another way', () => {
		const same = (a: string, b: string) => episodeKeys(a).some(key => episodeKeys(b).includes(key));
		for (const name of ['Hell Week: Part 1', 'Hell Week, Part 1', 'Hell Week Part One', 'Hell Week (1)', 'Hell Week (1re partie)']) expect([name, same(name, 'Hell Week (1)')]).toEqual([name, true]);
		expect(same('Part Two', 'Part 2')).toBe(true);
		expect(same('Hell Week: Part 1', 'Hell Week (2)')).toBe(false);
		expect(same('Hell Week: Part 1', 'Something: Part 1')).toBe(false);
		expect(same('Chapter One: The Vanishing', 'The Vanishing')).toBe(true);
	});
});

describe('ratings', () => {
	const ratings = { name: 'zip/CONTENT_INTERACTION/Ratings.csv', text: 'Profile Name,Title Name,Rating Type,Star Value,Thumbs Value\nMe,Heat,thumb,,2\nMe,Boots,thumb,,1\nMe,Ran,star,4,\nMe,Cleared,thumb,,0\nMe,Odd,star,-2,\nYou,Alien,thumb,,3' };
	const activity = { name: 'zip/CONTENT_INTERACTION/ViewingActivity.csv', text: `Profile Name,Start Time,Duration,Attributes,Title,Supplemental Video Type\nMe,${plainUtc('2024-01-01T12:00')},01:50:00,,Heat,\nMe,${plainUtc('2024-01-02T12:00')},00:50:00,,Boots: Bullseye,` };
	it('stars are ratings, thumbs are what the user says', () => {
		const { titles, thumbs, profiles } = readImport([activity, ratings], { profile: 'Me' });
		expect(profiles).toEqual(['Me', 'You']);
		expect(thumbs).toEqual(['down', 'up']);
		expect(titles.map(({ title, type, rating }) => [title, type, rating])).toEqual([['Heat', 'Movie', null], ['Boots: Bullseye', null, null], ['Boots', 'Series', null], ['Ran', null, 4]]);
		expect(titles[0]).toMatchObject({ isUnsure: false, viewings: [{ date: '2024-01-01' }] });
		expect(readImport([ratings, activity], { profile: 'Me', thumbs: { up: 4, down: 1.5 } }).titles.map(({ rating }) => rating)).toEqual([4, null, 1.5, 4]);
	});
	it('a show that was rated is not finished', () => {
		const matches = new Map<string, Match>();
		const [ran] = readImport([ratings]).titles.filter(({ title }) => title === 'Ran');
		addMatch(matches, { type: 'Series', id: 1, title: ran as ImportedTitle });
		expect(matches.get('tv-1')?.title.status).toBe('In Progress');
	});
});

describe('on TMDB', () => {
	const films = [{ id: 1, title: 'Kingsman: The Golden Circle' }];
	const shows = [{ id: 10, title: 'Boots', votes: 5, seasons: [['Pilot', 'Other']] }, { id: 11, title: 'Boots', votes: 4, seasons: [['The Pink Marine', 'Bullseye', 'Pilot']] },
		{ id: 12, title: 'Fire', votes: 50, seasons: [['Pilot'], ['Hell Week (1)', 'Twice'], ['Twice']] }, { id: 13, title: 'Kingsman', votes: 1, seasons: [['A']] }];
	const asCandidate = ({ id, title, votes = 100 }: { id: number; title: string; votes?: number }) => ({ id, title, originalTitle: title, year: '2020', votes });
	const plugin = {
		shows: () => true,
		language: () => 'fr-FR',
		library: { all: () => [] },
		tmdb: {
			candidates: async (name: string, _: number | null, type: string) => (type === 'Movie' ? films : shows).filter(({ title }) => title === name).map(asCandidate),
			details: async (_: string, id: number) => ({ id, seasons: shows.find(show => show.id === id)?.seasons.map((_, i) => ({ season_number: i + 1 })) }),
			season: async (id: number, season: number) => (shows.find(show => show.id === id)?.seasons[season - 1] ?? []).map((name, i) => ({ season, number: i + 1, name })),
		},
	} as unknown as ScreenModule;
	const match = async (...titles: string[]) => {
		const { matches, notFound } = await matchTitles(plugin, history(...titles), { update: () => {}, isCancelled: () => false });
		return { found: Array.from(matches, ([key, { title }]) => [key, title.status, title.episodeNames.map(({ name }) => name)]), notFound: notFound.map(({ title, episodeNames }) => [title, episodeNames.length]) };
	};
	it('films stay films, and the episodes tell which show it is', async () => {
		expect(await match('Kingsman: The Golden Circle', 'Boots: Bullseye', 'Boots: The Pink Marine')).toEqual({
			found: [['movie-1', 'Watched', []], ['tv-11', 'In Progress', ['Bullseye', 'The Pink Marine']]].map(([key, status, names]) => [key, key === 'movie-1' ? '' : status, names]), notFound: [],
		});
	});
	it('looks in the other seasons', async () => {
		expect((await match('Fire: Season 1: Hell Week: Part 1', 'Fire: Pilot')).found).toEqual([['tv-12', 'In Progress', ['Hell Week: Part 1', 'Pilot']]]);
	});
	it('without an episode in common, the user decides', async () => {
		expect((await match('Kingsman: Unknown', 'Boots: No', 'Boots: Neither')).notFound).toEqual([['Kingsman: Unknown', 0], ['Boots', 2]]);
	});
});
