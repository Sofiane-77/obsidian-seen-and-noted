import { describe, expect, it } from 'vitest';
import { hasFeature } from '../src/modules/screen/domain/features';
import { cleanWikitext, readQuotePage, readSeasonPages } from '../src/modules/screen/domain/wikiquote';
import type { HttpResponse } from '../src/modules/screen/providers/tmdb';
import { WikiquoteClient } from '../src/modules/screen/providers/wikiquote';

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

describe('the other languages', () => {
	const lines = (page: string, language: 'de' | 'es' | 'it' | 'pl' | 'tr' | 'ru') => readQuotePage(page, language).map(quote => quote.lines.map(({ speaker, text }) => `${speaker}> ${text}`));
	it('reads Italian: the name after the line, a dialogue in one bullet', () => {
		const page = "==Frasi==\n*Io [[ricordare|ricordo]]. ('''Ringo''')\n*Pensate ai bambini! ('''Helen''' in ''[[X (settima stagione)#Y|Y]]'')\n==Dialoghi==\n*'''Jules''': Come sono?<br/> '''Vincent''' {{NDR|ride, [[a|b]]}}: Che vuoi sapere?\n==Citazioni su ''X''==\n*Un capolavoro.\n==Altri progetti==\n*Y";
		expect(lines(page, 'it')).toEqual([['Ringo> Io ricordo.'], ['Helen> Pensate ai bambini!'], ['Jules> Come sono?', 'Vincent> Che vuoi sapere?']]);
	});
	it('reads Polish without the original and the explanations', () => {
		const page = "==Wypowiedzi postaci==\n===Neo===\n* Wow.\n** ''Whoa.'' (ang.)\n** '''Opis''': po skoku.\n==Dialogi==\n: '''Neo''': Co to?\n: '''Tank''': Broń.\n:* Opis: w programie.\n==O filmie==\n* Nudny.\n==Zobacz też==\n* [[Matrix]]";
		expect(lines(page, 'pl')).toEqual([['Neo> Wow.'], ['Neo> Co to?', 'Tank> Broń.']]);
	});
	it('reads German without the facts and the English line', () => {
		expect(lines('== Filminfo ==\n* Genre: Drama\n== Zitate ==\n{| \n| Danke\n|}\n=== Tyler ===\n* "Alles was du besitzt."\n:» \'\'"The things you own."\'\'\n== Weblink ==\n* Mehr', 'de')).toEqual([['Tyler> Alles was du besitzt.']]);
	});
	it('reads Spanish: the name under the line, the translation, a dialogue', () => {
		const page = "==Citas==\n* \"Tiempos difíciles.\"\n* \"La vida.\"\n**''Hipólito''\n*\"''Voilà.''\n**Traducción: \"Verá.\"\n**''Raymond''\n*\"- Está enamorada.\n:- ¿Desde cuándo?\"\n== Referencias ==\n* X";
		expect(lines(page, 'es')).toEqual([['> Tiempos difíciles.'], ['Hipólito> La vida.'], ['Raymond> Verá.'], ['> Está enamorada.', '> ¿Desde cuándo?']]);
	});
	it('reads Turkish, also a list without headings', () => {
		expect(lines("== Neo ==\n*Vay.\n==Diyaloglar==\n:'''Neo:''' Evet?\n:'''Trinity''': Hayır.\n== Oyuncular ==\n* Keanu", 'tr')).toEqual([['Neo> Vay.'], ['Neo> Evet?', 'Trinity> Hayır.']]);
		expect(lines('{{Film|a=\n*Oyuncu\n}}\n* Bir daha çal.\n* [[Öp beni.]]', 'tr')).toEqual([['> Bir daha çal.'], ['> Öp beni.']]);
		expect(lines('== Sahneler ==\n* [[X/1. sezon|1. sezon]]', 'tr')).toEqual([]);
	});
	it('reads the templates and the lists of Russian', () => {
		const page = "== Нео ==\n{{q|Проснись.<ref>X</ref>|Оригинал=Wake up.}}\n== Цитаты ==\n{{Q|'''Уолт''': Да!<br>'''Джесси''' [''кричит'']: Да, сука! ({{lang-en|Yeah}})|Комментарий=3 серия}}\n{{Q|Цитата=Нет.|Автор=Гус}}\n{{Q|— Ты?<br />— Я.}}\n== Диалоги ==\n* Беги.\n== О фильме ==\n* Шедевр.";
		expect(lines(page, 'ru')).toEqual([['Нео> Проснись.'], ['Уолт> Да!', 'Джесси> Да, сука!'], ['Гус> Нет.'], ['> Ты?', '> Я.'], ['> Беги.']]);
	});
	it('finds their seasons, not the links to an episode', () => {
		expect(readSeasonPages('[[I Simpson (settima stagione)#Tanto Apu|Tanto Apu]] [[I Simpson (settima stagione)|Settima stagione]] [[X (1. sezon)|1. sezon]] [[Игра (сезон 2)]] [[Gra (serial 2)]]').map(({ label }) => label))
			.toEqual(['Settima stagione', '1. sezon', 'сезон 2']);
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
	const found = { json: { results: { bindings: [
		{ page: { value: 'https://fr.wikiquote.org/wiki/Le_Fabuleux_Destin_d%27Am%C3%A9lie_Poulain' } },
		{ page: { value: 'https://pt.wikiquote.org/wiki/Am%C3%A9lie' } }, { page: { value: 'https://example.org/wiki/X' } }, {},
	] } } };
	it('finds the page with the TMDB number, once', async () => {
		const { client, urls } = setup([found]);
		expect(await client.find('Movie', 194)).toEqual({ fr: "Le Fabuleux Destin d'Amélie Poulain", pt: 'Amélie' });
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
