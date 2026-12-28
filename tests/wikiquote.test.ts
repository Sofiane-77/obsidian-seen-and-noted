import { describe, expect, it } from 'vitest';
import { hasFeature } from '../src/domain/features';
import { cleanWikitext, readQuotePage, readSeasonPages } from '../src/domain/wikiquote';
import type { HttpResponse } from '../src/tmdb';
import { WikiquoteClient } from '../src/wikiquote';

const texts = (page: string, language: 'fr' | 'en', isSeason = false) => readQuotePage(page, language, isSeason).map(({ text }) => text);
const LONG = 'This sentence is long enough to be understood alone.';

describe('French pages', () => {
	it('reads the character from the quote, or from the heading', () => {
		const page = `Intro {{citation|citation=Pas ici}}
== Citations ==
{{citation
|citation=
{{personnage|Driss}} : Pas d’bras, pas d’chocolat !<br />
|langue=fr}}
{{Réf Film|titre=Intouchables}}
== Neo ==
{{Citation|citation=Je sais [[w:fr:Kung-fu|le kung-fu]].|original=I know {{lang|en|kung fu}}.|langue=en}}`;
		expect(readQuotePage(page, 'fr')).toEqual([
			{ lines: [{ speaker: 'Driss', text: 'Pas d’bras, pas d’chocolat !' }], text: 'Pas d’bras, pas d’chocolat !' },
			{ lines: [{ speaker: 'Neo', text: 'Je sais le kung-fu.' }], text: 'Je sais le kung-fu.' },
		]);
	});
	it('keeps a short exchange together, with the names', () => {
		const page = '== Dialogues ==\n{{citation|citation=<poem>\n{{Personnage|Philippe}} (à Driss) : Ça vous gêne pas ?\n{{Personnage|Driss}} : Ça va, merci. Et vous ?</poem>}}';
		expect(texts(page, 'fr')).toEqual(['Philippe : Ça vous gêne pas ? — Driss : Ça va, merci. Et vous ?']);
	});
	it.each([
		['the book', '== Citations ==\n{{citation|citation=Du roman}}\n{{Réf Livre|titre=X}}'],
		['the critics', '== Citations au sujet du film ==\n{{citation|citation=Un chef-d’œuvre}}'],
		['a template nobody knows', '== Citations ==\n{{citation|citation=Avant {{mystère|a}} après}}'],
		['a template left open', '== Citations ==\n{{citation|citation=Jamais fermé'],
	])('leaves out %s', (_, page) => {
		expect(texts(page, 'fr')).toEqual([]);
	});
});

describe('English pages', () => {
	it('reads the lines of a character, without the stage directions', () => {
		const page = "== [[w:Eames|Eames]] ==\n* ''[In a firefight]'' You mustn't be afraid to dream ''a little'' bigger, darling. ''[aims]''\n** Said to Arthur\n* It keeps me sharp ''[snaps fingers]'', on the edge.\n== Cast ==\n* Tom Hardy - Eames";
		expect(readQuotePage(page, 'en').map(({ lines }) => lines[0])).toEqual([
			{ speaker: 'Eames', text: "You mustn't be afraid to dream a little bigger, darling." },
			{ speaker: 'Eames', text: 'It keeps me sharp, on the edge.' },
		]);
	});
	it('reads a dialogue, the colon in or out of the bold', () => {
		const page = "== Dialogue ==\n:''[Mal holds a gun]''\n:'''Cobb''': No use, right?\n:''[pause]''\n:'''Mal:''' That depends.\n\n:'''Cobb''' ''[later]'': Alone.";
		expect(texts(page, 'en')).toEqual(['Cobb: No use, right? — Mal: That depends.', 'Alone.']);
	});
	it('cuts a long conversation, without the lines that mean nothing alone', () => {
		const page = `== Dialogue ==\n${Array.from({ length: 4 }, (_, i) => `:'''A''': ${LONG} ${i}\n:'''B''': What?`).join('\n')}`;
		expect(texts(page, 'en')).toEqual([0, 1, 2, 3].map(i => `${LONG} ${i}`));
	});
	it('does not take an episode for a character', () => {
		expect(readQuotePage('== Pilot ==\n* Say my name.', 'en', true)[0]?.lines).toEqual([{ speaker: '', text: 'Say my name.' }]);
	});
	it('says a line once, and drops the endless ones', () => {
		expect(texts(`== Cobb ==\n* Again.\n* Again.\n* ${'word '.repeat(200)}`, 'en')).toEqual(['Again.']);
	});
	it('ignores everything under the heading "About"', () => {
		expect(texts("== About ''X'' ==\n=== Critics ===\n* Great.\n== Neo ==\n* Whoa.", 'en')).toEqual(['Whoa.']);
	});
});

it('cleans the text, and keeps the cuts', () => {
	expect(cleanWikitext("A&nbsp;[...] '''b'''<ref>c</ref> &#233;<!-- d --> [https://example.org e] {{e|e}}")).toBe('A [...] b é e e');
});

it('finds the pages of the seasons once', () => {
	expect(readSeasonPages('[[Breaking Bad (season 1)|Season 1]] [[Breaking Bad (season 1)]] [[Friends (season 10)|10]] [[Season of the Witch]] [[w:X|Y]]')).toEqual([
		{ page: 'Breaking Bad (season 1)', label: 'Season 1' }, { page: 'Friends (season 10)', label: '10' },
	]);
});

it('goes away with the quotes', () => {
	expect(hasFeature([], 'quoteSearch')).toBe(true);
	expect(hasFeature(['quotes'], 'quoteSearch')).toBe(false);
});

function setup(answers: (Partial<HttpResponse> | Error)[]) {
	const urls: URL[] = [];
	const client = new WikiquoteClient(async url => {
		urls.push(new URL(url));
		const answer = answers.shift() ?? {};
		if (answer instanceof Error) throw answer;
		return { status: 200, headers: {}, json: {}, ...answer };
	});
	return { client, urls };
}

describe('Wikiquote', () => {
	const found = { json: { results: { bindings: [{ fr: { value: 'https://fr.wikiquote.org/wiki/Le_Fabuleux_Destin_d%27Am%C3%A9lie_Poulain' } }] } } };
	it('finds the page with the TMDB number, once', async () => {
		const { client, urls } = setup([found]);
		expect(await client.find('Movie', 194)).toEqual({ fr: "Le Fabuleux Destin d'Amélie Poulain" });
		await client.find('Movie', 194);
		expect(urls).toHaveLength(1);
		expect(urls[0]?.searchParams.get('query')).toContain('wdt:P4947 "194"');
	});
	it('uses the other number for a show', async () => {
		const { client, urls } = setup([]);
		expect(await client.find('Series', 1396)).toEqual({});
		expect(urls[0]?.searchParams.get('query')).toContain('wdt:P4983 "1396"');
	});
	it('reads a page', async () => {
		const { client } = setup([{ json: { parse: { wikitext: '== Neo ==\n* Whoa.' } } }]);
		expect(await client.page('en', 'The Matrix (film)')).toMatchObject({ url: 'https://en.wikiquote.org/wiki/The_Matrix_(film)', quotes: [{ text: 'Whoa.' }], seasons: [] });
	});
	it('has nothing for a page that is gone', async () => {
		const { client } = setup([{ json: { error: { code: 'missingtitle' } } }]);
		expect((await client.page('en', 'X')).quotes).toEqual([]);
	});
	it.each([[{ status: 429 }, 'limit'], [{ status: 500 }, 'unavailable'], [new Error('net'), 'offline'], [{ json: null }, 'unavailable']])('explains %j, then can try again', async (answer, code) => {
		const { client } = setup([answer, { json: { parse: { wikitext: '' } } }]);
		await expect(client.page('en', 'X')).rejects.toMatchObject({ code });
		await expect(client.page('en', 'X')).resolves.toBeTruthy();
	});
});
