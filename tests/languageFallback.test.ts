// What TMDB does not have in the chosen language: the same language from elsewhere first, then English.
import { expect, test } from 'vitest';
import { originQuery } from '../src/modules/screen/domain/keyless';
import { LANGUAGES, neighbourOf, wikidataCodes } from '../src/modules/screen/domain/languages';
import { TmdbClient } from '../src/modules/screen/providers/tmdb';

type Texts = { title?: string; overview?: string; tagline?: string; translations?: object };
function film(language: string, answers: Record<string, Texts>, { original = 'Finding Nemo', from = 'en', apiKey = 'k' } = {}) {
	const asked: string[] = [];
	const client = new TmdbClient(async url => {
		const code = new URL(url).searchParams.get('language') ?? '';
		asked.push(code);
		return { status: 200, headers: {}, json: { id: 12, title: original, original_title: original, original_language: from, overview: '', tagline: '', ...answers[code] } };
	}, () => ({ apiKey, language }), () => Promise.resolve());
	return { asked, read: () => client.details('Movie', 12) };
}

test.each([
	['fr-CA', 'fr-FR'], ['fr-FR', 'fr-CA'], ['es-MX', 'es-ES'], ['es-ES', 'es-MX'], ['pt-BR', 'pt-PT'], ['pt-PT', 'pt-BR'], ['no-NO', 'nb-NO'],
	['zh-TW', 'zh-HK'], ['zh-HK', 'zh-TW'], ['zh-CN', 'zh-SG'], ['pt', 'pt-BR'], ['fr-BE', 'fr-FR'], ['es-AR', 'es-MX'], ['de-AT', 'de-DE'],
	['it-IT', null], ['de', null], ['zh-XX', null], ['xx-YY', null], ['', null],
])('the neighbour of "%s" is %s', (code, other) => { expect(neighbourOf(code)).toBe(other); });

test('a neighbour is never the language itself, nor another writing of Chinese', () => {
	for (const code of LANGUAGES) expect(neighbourOf(code)).not.toBe(code);
	const isTraditional = (code: string | null) => ['zh-TW', 'zh-HK', 'zh-MO'].includes(code ?? '');
	for (const code of ['zh', 'zh-CN', 'zh-SG', 'zh-TW', 'zh-HK', 'zh-MO']) expect(isTraditional(neighbourOf(code))).toBe(isTraditional(code));
});

test('a film without a text in Canadian French has the one of France', async () => {
	const { asked, read } = film('fr-CA', { 'fr-FR': { title: 'Le Monde de Nemo', overview: 'Un poisson', tagline: 'Plouf' }, 'en-US': { overview: 'A fish' } });
	expect(await read()).toMatchObject({ title: 'Le Monde de Nemo', overview: 'Un poisson', tagline: 'Plouf' });
	expect(asked).toEqual(['fr-CA', 'fr-FR']);
});

test('English comes last', async () => {
	const { asked, read } = film('pt-BR', { 'en-US': { overview: 'A fish' } });
	expect(await read()).toMatchObject({ title: 'Finding Nemo', overview: 'A fish' });
	expect(asked).toEqual(['pt-BR', 'pt-PT', 'en-US']);
});

test('nothing more is asked when the text is there, and the title of the country stays', async () => {
	// Many films keep their original title in France: the one of Canada would be wrong
	const { asked, read } = film('fr-FR', { 'fr-FR': { title: 'Inception', overview: 'Un voleur' }, 'fr-CA': { title: 'Origine', overview: 'x' } }, { original: 'Inception' });
	expect(await read()).toMatchObject({ title: 'Inception', overview: 'Un voleur' });
	expect(asked).toEqual(['fr-FR']);
});

test('a translated title is not replaced when only the overview is missing', async () => {
	const { read } = film('fr-CA', { 'fr-CA': { title: 'Trouver Nemo' }, 'fr-FR': { title: 'Le Monde de Nemo', overview: 'Un poisson' } });
	expect(await read()).toMatchObject({ title: 'Trouver Nemo', overview: 'Un poisson' });
});

test.each([['fr-CA', 'fr-FR', 'CA'], ['pt', 'pt-BR', 'PT']])('a title that is the same as the original one stays when it was written for %s', async (language, other, country) => {
	const own = (title: string) => ({ translations: { translations: [{ iso_639_1: language.slice(0, 2), iso_3166_1: country, data: { title } }] } });
	const next = { title: 'Other', overview: 'A text' };
	expect(await film(language, { [other]: { ...next, ...own('Finding Nemo') } }).read()).toMatchObject({ title: 'Finding Nemo', overview: 'A text' });
	// Nobody wrote one
	expect(await film(language, { [other]: { ...next, ...own('') } }).read()).toMatchObject({ title: 'Other', overview: 'A text' });
});

test('a title in another alphabet is looked for next door before English', async () => {
	const names = { 'zh-TW': { overview: 'x' }, 'zh-HK': { title: '千與千尋' }, 'en-US': { title: 'Spirited Away' } };
	const { asked, read } = film('zh-TW', names, { original: '千と千尋の神隠し', from: 'ja' });
	expect(await read()).toMatchObject({ title: '千與千尋', overview: 'x' });
	expect(asked).toEqual(['zh-TW', 'zh-HK']);
});

test('English is not looked for elsewhere', async () => {
	const { asked, read } = film('en-GB', {});
	await read();
	expect(asked).toEqual(['en-GB']);
});

test('Wikidata is asked with its own codes, in their order', () => {
	expect([wikidataCodes('no-NO'), wikidataCodes('no'), wikidataCodes('pt-BR'), wikidataCodes('pt-PT'), wikidataCodes('fr-FR'), wikidataCodes('zh-TW')[0], wikidataCodes('zh-HK')[0]])
		.toEqual([['nb'], ['nb'], ['pt-br', 'pt'], ['pt'], ['fr'], 'zh-tw', 'zh-hk']);
	// "zh" is mostly simplified there
	for (const code of ['zh-TW', 'zh-HK', 'zh-MO']) expect(wikidataCodes(code)).not.toContain('zh');
	const query = originQuery('tt0266543', 'pt-BR');
	expect(query.indexOf('"pt-br"')).toBeLessThan(query.indexOf('"pt"'));
	expect(query).toContain('BIND(COALESCE(?label0,?label1) AS ?label)');
});
