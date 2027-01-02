import { describe, expect, it, vi } from 'vitest';
import { DogDieClient, DogDieError, wantedTitle, type WantedTitle } from '../src/modules/screen/providers/dogDie';
import { mergeProperties } from '../src/modules/screen/domain/merge';
import { parseSearch } from '../src/modules/screen/domain/search';
import { isAbout, isNoteOld, itemNumber, readItems, readNotedVotes, readTopics, readVotes, toldBySubject, verdictOf, votesBySubject, writeVotes } from '../src/modules/screen/domain/dogDie';
import type { HttpResponse } from '../src/modules/screen/providers/tmdb';
import { media } from './helpers';

vi.mock('obsidian', () => ({ getLanguage: () => 'en' }));

const DAY = 86_400_000;
const HEAT: WantedTitle = { type: 'Movie', tmdbId: 949, imdbId: 'tt0113277', titles: ['Heat'], year: 1995 };
const item = (id: number, more = {}) => ({ id, name: 'Heat', releaseYear: 1995, itemTypeName: 'Movie', imdbId: 'tt0113277', tmdbId: 949, ...more });
const stat = (topicId: number, topicName: string, yesSum: unknown, noSum: unknown) => ({ topicId, topicName, yesSum, noSum });
const DOG = stat(153, 'a dog dies', 9, 1);

function setup(answers: Record<string, unknown>, { key = 'secret', file = null as unknown, pages = {} as Record<string, number> } = {}) {
	const paths: string[] = [];
	const state = { now: Date.UTC(2026, 11, 30), key, file, removed: 0, answers };
	const client = new DogDieClient(async (url, headers) => {
		expect(headers['X-API-KEY']).toBe(state.key);
		expect(url).not.toContain(state.key);
		const path = url.replace('https://www.doesthedogdie.com/api/v3', '');
		paths.push(path);
		const answer = state.answers[path];
		if (answer instanceof Error) throw answer;
		const full = (answer ?? { status: 404 }) as Partial<HttpResponse>;
		return 'status' in full ? { status: 200, headers: {}, json: null, ...full } : { status: 200, headers: {}, json: answer };
	}, { read: async () => state.file, write: async data => { state.file = JSON.parse(JSON.stringify(data)); }, remove: async () => { state.file = null; state.removed++; } }, () => state.key, () => pages, () => state.now);
	return { client, paths, state };
}

describe('answers of DoesTheDogDie', () => {
	it('are read whatever their shape', () => {
		expect(readItems({ items: [item(1, { releaseYear: '1995' })] })).toMatchObject([{ id: 1, year: 1995, type: 'Movie' }]);
		expect(readItems([item(2, { itemTypeName: 'TV Show' }), item(3, { itemTypeName: 'Book' }), null, { id: 'x' }]).map(({ type }) => type)).toEqual(['Series', null]);
		expect(readVotes({ topicItemStats: [DOG, stat(1, 'a', '7', 2), stat(2, 'nobody voted', 0, 0), stat(3, 'broken', -1, 'x'), { topic: { id: 4, name: 'b' }, yesSum: 1, noSum: 0 }] })?.map(({ id, yes }) => [id, yes])).toEqual([[153, 9], [1, 7], [4, 1]]);
		expect([readVotes(null), readVotes([]), readVotes({ error: 'no' })]).toEqual([null, null, null]);
		expect(readTopics([{ id: 2, name: 'b' }, { id: 1, name: 'a' }, { id: 3 }])).toEqual([{ id: 1, name: 'a' }, { id: 2, name: 'b' }]);
	});
	it('are the ones of the whole show, not of an episode', () => {
		expect(readVotes({ topicItemStats: [stat(153, 'a dog dies', 47, 231), stat(153, 'a dog dies', 7, 1), stat(1, 'a', 1, 0), stat(1, 'a', 3, 1)] })).toEqual([{ id: 153, name: 'a dog dies', yes: 47, no: 231 }, { id: 1, name: 'a', yes: 3, no: 1 }]);
	});
	it('are not tied to what only looks like a subject', () => {
		expect([isAbout('Animal cruelty', 'animals were harmed in the making'), isAbout('Drugs or alcohol', 'there\'s addiction stigma'), isAbout('Violence against children', 'a kid dies'), isAbout('Homophobia or transphobia', 'an LGBT person dies'), isAbout('Sexual violence', 'there are incestuous relationships')]).toEqual([false, false, false, false, false]);
		expect([isAbout('Death of a child', 'a kid dies'), isAbout('Spiders or insects', 'there\'s bedbugs'), isAbout('Violence against children', 'there\'s abusive parents'), isAbout('Drugs or alcohol', 'there\'s addiction')]).toEqual([true, true, true, true]);
	});
	it('say yes sooner than no, and never from one vote', () => {
		expect([[1, 0], [0, 2], [3, 0], [6, 4], [5, 5], [2, 8], [0, 4], [0, 5], [362, 9]].map(([yes = 0, no = 0]) => verdictOf({ yes, no }))).toEqual(['few', 'few', 'yes', 'yes', 'mixed', 'no', 'few', 'no', 'yes']);
		expect([[2, 1], [2, 2], [3, 1], [3, 3]].map(([yes = 0, no = 0]) => verdictOf({ yes, no }))).toEqual(['few', 'few', 'yes', 'mixed']);
	});
	it('go with our subjects', () => {
		const about = (topic: string) => ['Animal death', 'Animal cruelty', 'Sexual violence', 'Domestic violence', 'Violence against children', 'Death of a child', 'Suicide', 'Self-harm', 'Death of a loved one', 'Pregnancy loss', 'Serious illness', 'Eating disorder', 'Drugs or alcohol', 'Racism', 'Homophobia or transphobia', 'Gore', 'Torture', 'Jump scares', 'Flashing lights', 'Needles', 'Spiders or insects', 'Vomiting'].filter(subject => isAbout(subject, topic)).join('+');
		expect(Object.fromEntries(['a dog dies', 'a pet dies', 'animals are abused', 'someone is raped onscreen', 'someone is sexually assaulted', 'there\'s domestic violence', 'a child is abused', 'a kid dies', 'someone dies by suicide', 'someone attempts suicide', 'someone self harms', 'a parent dies', 'someone miscarries', 'a baby is stillborn', 'someone has cancer', 'someone has an eating disorder', 'someone uses drugs', 'alcohol abuse', 'someone says the n-word', 'there are homophobic slurs', 'someone is misgendered', 'there\'s blood/gore', 'someone is tortured', 'there are jumpscares', 'there are flashing lights or images', 'needles/syringes are used', 'there are spiders', 'there are bugs', 'someone vomits', 'the ending is sad', 'someone drives a car', 'a mentally ill person is violent'].map(topic => [topic, about(topic)]))).toMatchInlineSnapshot(`
			{
			  "a baby is stillborn": "Pregnancy loss",
			  "a child is abused": "Violence against children",
			  "a dog dies": "Animal death",
			  "a kid dies": "Death of a child",
			  "a mentally ill person is violent": "",
			  "a parent dies": "Death of a loved one",
			  "a pet dies": "Animal death",
			  "alcohol abuse": "Drugs or alcohol",
			  "animals are abused": "Animal cruelty",
			  "needles/syringes are used": "Needles",
			  "someone attempts suicide": "Suicide",
			  "someone dies by suicide": "Suicide",
			  "someone drives a car": "",
			  "someone has an eating disorder": "Eating disorder",
			  "someone has cancer": "Serious illness",
			  "someone is misgendered": "Homophobia or transphobia",
			  "someone is raped onscreen": "Sexual violence",
			  "someone is sexually assaulted": "Sexual violence",
			  "someone is tortured": "Torture",
			  "someone miscarries": "Pregnancy loss",
			  "someone says the n-word": "Racism",
			  "someone self harms": "Self-harm",
			  "someone uses drugs": "Drugs or alcohol",
			  "someone vomits": "Vomiting",
			  "the ending is sad": "",
			  "there are bugs": "Spiders or insects",
			  "there are flashing lights or images": "Flashing lights",
			  "there are homophobic slurs": "Homophobia or transphobia",
			  "there are jumpscares": "Jump scares",
			  "there are spiders": "Spiders or insects",
			  "there's blood/gore": "Gore",
			  "there's domestic violence": "Domestic violence",
			}
		`);
	});
	it('are looked for in the words of the user too', () => {
		expect([isAbout('Clowns', 'there are clowns'), isAbout('clown', 'there are clowns'), isAbout('Art', 'someone is hurt'), isAbout('Art', 'a party'), isAbout('C++ (x', 'a')]).toEqual([true, true, false, false, false]);
	});
	it('keep the worst news of a subject and never turn silence into a no', () => {
		const votes = [{ id: 153, name: 'a dog dies', yes: 0, no: 40 }, { id: 2, name: 'a cat dies', yes: 9, no: 1 }, { id: 3, name: 'there are jumpscares', yes: 0, no: 30 }, { id: 4, name: 'there are spiders', yes: 5, no: 5 }, { id: 5, name: 'someone vomits', yes: 1, no: 0 }];
		expect(votesBySubject(votes, ['Suicide', 'Jump scares', 'Vomiting', 'Spiders or insects', 'Animal death']).map(({ subject, verdict, votes: about }) => [subject, verdict, about.map(({ id }) => id)])).toEqual([
			['Animal death', 'yes', [2]], ['Spiders or insects', 'mixed', [4]], ['Suicide', 'few', []], ['Vomiting', 'few', [5]], ['Jump scares', 'no', [3]],
		]);
		expect(votesBySubject(votes, [])).toHaveLength(22);
		expect(votesBySubject(votes, [], [{ id: 2, name: 'a cat dies' }])).toMatchObject([{ subject: 'a cat dies', verdict: 'yes' }]);
		// A cat nobody is sure about: the "no" of the dog does not speak for it
		expect(votesBySubject([{ id: 153, name: 'a dog dies', yes: 0, no: 40 }, { id: 2, name: 'a cat dies', yes: 1, no: 0 }], ['Animal death'])[0]?.verdict).toBe('few');
	});
	it('name a page by its address or its number', () => {
		expect(['https://www.doesthedogdie.com/media/10752', ' 10752 ', 'https://www.doesthedogdie.com/media/10752?x=1#a', 'https://example.com/media/1', '', '0'].map(itemNumber)).toEqual([10752, 10752, 10752, null, null, null]);
	});
});

it('tells in which episodes, once asked', async () => {
	const rating = (index1: number, index2: number, yes: number, no: number, voteSum = 0) => ({ index1, index2, yes, no, voteSum });
	const { client, paths } = setup({
		'/items/11/ratings?topicId=153': [rating(3, 9, 1, 0), rating(1, 4, 1, 0, 2), rating(1, 4, 1, 0), rating(-1, -1, 1, 0), rating(1, 1, 1, 0, -2), rating(5, 1, 0, 1), rating(6, -1, 1, 0)],
		'/items/11/ratings?topicId=1': [rating(3, 9, 0, 1), rating(3, 10, 1, 0)],
	});
	expect(await client.episodes(11, [153])).toEqual([{ season: 1, episode: 4 }, { season: 3, episode: 9 }, { season: 6, episode: null }]);
	// Two subjects of theirs, and what is known is not asked again
	expect((await client.episodes(11, [153, 1])).map(({ season, episode }) => [season, episode])).toEqual([[1, 4], [3, 10], [6, null]]);
	expect(paths).toHaveLength(2);
	expect(await client.episodes(11, [7])).toEqual([]);
});

describe('what a note keeps', () => {
	const checkedOn = new Date(2026, 11, 30, 15, 20).getTime();
	const SAD = [{ id: 4, name: 'the ending is sad' }];
	const page = { warnings_page: 'https://www.doesthedogdie.com/media/7', warnings_checked: '2026-12-30' };
	it('is the subjects of the user, without the votes', () => {
		const votes = [{ id: 1, name: 'a dog dies', yes: 9, no: 1 }, { id: 2, name: 'there are clowns', yes: 30, no: 0 }, { id: 3, name: 'someone vomits', yes: 0, no: 30 }, { id: 4, name: 'the ending is sad', yes: 5, no: 5 }];
		expect(writeVotes(7, checkedOn, votesBySubject(votes, ['Animal death', 'Vomiting', 'Suicide'], SAD))).toEqual({ ...page, reported_warnings: ['Animal death'], disputed_warnings: ['the ending is sad'], unlikely_warnings: ['Vomiting'] });
		expect(writeVotes(7, checkedOn, votesBySubject([], ['Suicide']))).toEqual(page);
	});
	it('says the same as the votes once read again', () => {
		const names = ['a dog dies', 'animals are abused', 'someone is tortured', 'the ending is sad', 'there is blood, gore', 'someone is raped', 'there are clowns', 'someone dies by suicide'];
		const topics = [...SAD, { id: 5, name: names[4]! }];
		let seed = 7;
		const random = (max: number) => (seed = (seed * 48271) % 2147483647) % max;
		const verdicts = (all: ReturnType<typeof votesBySubject>) => all.map(({ subject, verdict }) => [subject, verdict]);
		const told: unknown[] = [], readAgain: unknown[] = [];
		for (let i = 0; i < 2000; i++) {
			const votes = names.map((name, index) => ({ id: index + 1, name, yes: random(5), no: random(12) })).filter(({ yes, no }) => yes + no > 0);
			const subjects = i % 2 ? [] : ['Animal death', 'Torture', 'Clowns', 'Suicide'];
			const first = votesBySubject(votes, subjects, i % 3 ? topics : []);
			told.push(verdicts(first));
			readAgain.push(verdicts(toldBySubject(readNotedVotes(writeVotes(7, checkedOn, first))!, subjects, i % 3 ? topics : [])));
		}
		expect(readAgain).toEqual(told);
	});
	it('can be changed by hand, in either language', () => {
		const noted = readNotedVotes({ ...page, reported_warnings: ['mort d\'un animal', 'my own line'], disputed_warnings: 'Sursauts', unlikely_warnings: ['Animal death'] });
		expect(toldBySubject(noted!, ['Animal death', 'Jump scares', 'Gore']).map(({ verdict }) => verdict)).toEqual(['yes', 'mixed', 'few']);
		expect(readNotedVotes({ ...page, reported_warnings: null })?.told.size).toBe(0);
		expect([{}, { reported_warnings: ['Suicide'] }, { ...page, warnings_page: 'x' }, { ...page, warnings_checked: 'x' }].map(readNotedVotes)).toEqual([null, null, null, null]);
	});
	it('is asked again for a recent title or new subjects only', () => {
		const later = checkedOn + 400 * DAY;
		expect([isNoteOld({ checkedOn }, 1995, '', later), isNoteOld({ checkedOn }, 2027, '', later), isNoteOld({ checkedOn }, 2027, '', checkedOn + DAY), isNoteOld({ checkedOn }, null, '', later)]).toEqual([false, true, false, true]);
		expect([isNoteOld({ checkedOn }, 1995, '2026-12-29', later), isNoteOld({ checkedOn }, 1995, '2027-01-02', later)]).toEqual([false, true]);
	});
	it('stays one reading when two notes become one and can be searched', () => {
		const theirs = { reported_warnings: ['Suicide'], warnings_page: '8', warnings_checked: '2026-01-01' };
		const both = mergeProperties({ Title: 'A', ...page, unlikely_warnings: ['Gore'] }, { Title: 'A', ...theirs });
		expect([both.differs, Object.keys(both.changes).filter(name => name.includes('warnings'))]).toEqual([[], []]);
		expect(mergeProperties({ Title: 'A' }, { Title: 'A', ...theirs }).changes).toMatchObject(theirs);
		expect(parseSearch('avertissement:animal')({ ...media(), reported: ['Animal death'] })).toBe(true);
	});
});

describe('finding a title', () => {
	const FOUND = { '/items?imdb=tt0113277': [item(7)], '/items/7': { ...item(7), topicItemStats: [DOG] } };
	it('asks once, then remembers', async () => {
		const { client, paths, state } = setup(FOUND);
		expect(await client.votes(HEAT)).toMatchObject({ id: 7, name: 'Heat', year: 1995, votes: [{ id: 153, name: 'a dog dies', yes: 9, no: 1 }] });
		await client.votes(HEAT);
		expect(paths).toEqual(['/items?imdb=tt0113277', '/items/7']);
		expect(JSON.stringify(state.file)).not.toContain('secret');
		const later = setup(FOUND, { file: state.file });
		await later.client.votes(HEAT);
		expect(later.paths).toEqual([]);
	});
	it('does not ask twice at the same time', async () => {
		const { client, paths } = setup(FOUND);
		await Promise.all([client.votes(HEAT), client.votes(HEAT)]);
		expect(paths).toHaveLength(2);
	});
	it('never takes a show for a film with the same number, nor another year', async () => {
		const { client } = setup({ '/items?imdb=tt0113277': [], '/items?tmdb=949': [item(1, { itemTypeName: 'TV Show' }), item(2, { releaseYear: 2020, imdbId: null }), item(3, { imdbId: 'tt9999999' })], '/items?q=Heat': [item(4, { releaseYear: 1986, imdbId: null }), item(5, { name: 'Heat Wave', imdbId: null })] });
		expect(await client.votes(HEAT)).toBeNull();
	});
	it('leaves empty records and keeps the one with the most votes', async () => {
		const { client } = setup({ '/items?imdb=tt0113277': [item(1)], '/items/1': { ...item(1), topicItemStats: [] }, '/items?tmdb=949': [item(1), item(2), item(3)], '/items/2': { ...item(2), topicItemStats: [DOG] }, '/items/3': { ...item(3), topicItemStats: [DOG, stat(2, 'a cat dies', 1, 5)] } });
		expect((await client.votes(HEAT))?.id).toBe(3);
	});
	it('finds it by name when the numbers say nothing', async () => {
		const { client, paths } = setup({ '/items?q=Heat': [item(6, { imdbId: null, tmdbId: null })], '/items/6': { ...item(6), topicItemStats: [DOG] } });
		expect((await client.votes(HEAT))?.id).toBe(6);
		expect(paths).toEqual(['/items?imdb=tt0113277', '/items?q=Heat', '/items/6']);
	});
	it('knows a film of the same name and year is another one', async () => {
		const { client, paths } = setup({ '/items?q=Heat': [item(8, { imdbId: null, tmdbId: 5 }), item(9, { imdbId: null, name: 'Heat, translated' })], '/items/9': { ...item(9), topicItemStats: [DOG] } });
		expect((await client.votes(HEAT))?.id).toBe(9);
		expect(paths).toEqual(['/items?imdb=tt0113277', '/items?q=Heat', '/items/9']);
	});
	it('follows the page the user gave, or none', async () => {
		const { client, paths } = setup({ '/items/42': { ...item(42, { name: 'Other' }), topicItemStats: [DOG] } }, { pages: { 'movie-949': 42 } });
		expect((await client.votes(HEAT))?.id).toBe(42);
		expect(paths).toEqual(['/items/42']);
		const none = setup(FOUND, { pages: { 'movie-949': 0 } });
		expect(await none.client.votes(HEAT)).toBeNull();
		expect(none.paths).toEqual([]);
	});
	it('says when it found nothing, and looks again a few days later', async () => {
		const { client, paths, state } = setup({});
		expect(await client.votes(HEAT)).toBeNull();
		expect(await client.votes(HEAT)).toBeNull();
		expect(paths).toHaveLength(3);
		state.now += 4 * DAY;
		await client.votes(HEAT);
		expect(paths).toHaveLength(6);
	});
});

describe('what is kept', () => {
	const FOUND = { '/items?imdb=tt0113277': [item(7)], '/items/7': { ...item(7), topicItemStats: [DOG] } };
	it('is never older than thirty days, even offline', async () => {
		const { client, state } = setup(FOUND);
		await client.votes(HEAT);
		state.answers = { '/items?imdb=tt0113277': new Error('offline') };
		state.now += 20 * DAY;
		expect(await client.votes(HEAT)).toMatchObject({ id: 7, checkedOn: Date.UTC(2026, 11, 30) });
		await expect(client.votes(HEAT, true)).rejects.toMatchObject({ code: 'offline' });
		state.now += 11 * DAY;
		expect(client.known(HEAT)).toBeNull();
		await expect(client.votes(HEAT)).rejects.toMatchObject({ code: 'offline' });
		const next = setup({}, { file: state.file });
		next.state.now = state.now;
		await next.client.load();
		await vi.waitFor(() => expect(next.state.file).toEqual({ titles: {}, names: {}, topics: null }), { timeout: 60_000 });
	});
	it('goes away with the key', async () => {
		const { client, state } = setup(FOUND);
		await client.votes(HEAT);
		await client.forget();
		expect([state.file, state.removed, client.known(HEAT)]).toEqual([null, 1, null]);
	});
	it('survives a broken file', async () => {
		for (const file of ['x', { titles: null }, { titles: { 'movie-949': { at: 1 } }, names: {} }]) expect(await setup(FOUND, { file }).client.votes(HEAT)).toMatchObject({ id: 7 });
	});
	it('has their subjects for the settings', async () => {
		const { client, paths } = setup({ '/topics': [{ id: 153, name: 'a dog dies' }] });
		await client.topics();
		expect(await client.topics()).toEqual([{ id: 153, name: 'a dog dies' }]);
		expect(paths).toEqual(['/topics']);
	});
});

describe('problems', () => {
	it('sends nothing without a key', async () => {
		const { client, paths } = setup({}, { key: ' ' });
		await expect(client.votes(HEAT)).rejects.toMatchObject({ code: 'missing-key' });
		expect(paths).toEqual([]);
	});
	it.each([[401, 'invalid-key'], [403, 'refused'], [500, 'unavailable'], [200, 'unavailable']])('%i is told, never taken for "nothing in it"', async (status, code) => {
		const { client } = setup({ '/items?imdb=tt0113277': { status, headers: {}, json: null } });
		await expect(client.votes(HEAT)).rejects.toMatchObject({ code });
		expect(client.known(HEAT)).toBeNull();
	});
	it('waits when the limit is reached', async () => {
		const { client, paths, state } = setup({ '/items?imdb=tt0113277': { status: 429, headers: { 'Retry-After': '120' }, json: null } });
		await expect(client.votes(HEAT)).rejects.toBeInstanceOf(DogDieError);
		await expect(client.votes(HEAT)).rejects.toMatchObject({ code: 'limit' });
		expect(paths).toHaveLength(1);
		state.now += 121_000;
		state.answers = { '/items?imdb=tt0113277': [item(7)], '/items/7': { ...item(7), topicItemStats: [DOG] } };
		expect((await client.votes(HEAT))?.id).toBe(7);
	});
	it('stops before going over the minute', async () => {
		const { client, paths } = setup({ '/items?imdb=tt0113277': { status: 200, headers: { 'X-RateLimit-Remaining-Minute': '0' }, json: [item(7)] } });
		await expect(client.votes(HEAT)).rejects.toMatchObject({ code: 'limit' });
		expect(paths).toHaveLength(1);
	});
	it('works for a title typed by hand', async () => {
		const title = wantedTitle(media({ 'TMDB ID': undefined, tags: ['tvtracker'], release_date: '1995' }));
		const { client, paths } = setup({ '/items?q=Heat': [item(6, { imdbId: null })], '/items/6': { ...item(6), topicItemStats: [DOG] } });
		expect((await client.votes(title))?.id).toBe(6);
		expect(paths).toEqual(['/items?q=Heat', '/items/6']);
	});
});
