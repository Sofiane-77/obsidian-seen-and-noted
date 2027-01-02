// The line above the library when a good part of the notes is in the other language: once, and nothing is asked to TMDB before a yes.
import { expect, test, vi } from 'vitest';
import { isGoodPart, writtenIn } from '../src/modules/screen/domain/genres';
import { LanguageOffer } from '../src/modules/screen/ui/languageOffer';
import { FakeElement } from './support/elements';
import { startPlugin, type SeenAndNoted } from './support/plugin';
import { FakeVault } from './support/vault';

const note = (id: number, genre: string, saga = '') => `---\nTitle: Film ${id}\nType: Movie\nTMDB ID: ${id}\nGenre: ${genre}\n${saga ? `belongs_to_collection: ${saga}\n` : ''}Status: Watched\nwatched:\n  - 2026-12-0${id % 9 + 1}\ntags:\n  - tvtracker\n---\n`;
const notes = (...genres: string[]) => Object.fromEntries(genres.map((genre, i) => [`Films/${i + 1}.md`, note(i + 1, genre)]));
const ENGLISH = Array<string>(6).fill('Drama, Crime');
const start = (files: Record<string, string>, settings: object = {}) => startPlugin(new FakeVault(files), { folder: 'Films', apiKey: 'k', language: 'fr-FR', hiddenFeatures: [], ...settings });
function offerOf(plugin: SeenAndNoted) {
	const element = new FakeElement();
	const offer = new LanguageOffer(plugin, element as unknown as HTMLElement);
	const all = (from: FakeElement): FakeElement[] => [from, ...from.children.flatMap(all)];
	const refresh = () => { offer.refresh(); return element.textContent; };
	return { refresh, press: (text: string) => all(element).find(({ tag, textContent }) => tag === 'button' && textContent === text)?.click() };
}

test.each([
	['Drama, Crime', 'en'], ['Drame, Crime', 'fr'], ['Science-Fiction', 'fr'], ['Science Fiction', 'en'],
	['Action, Thriller', null], ['Comedy, Comédie', null], ['Drama, Komödie', null], ['', null],
])('the genres "%s" say %s', (genres, language) => {
	expect(writtenIn(genres.split(', ').filter(Boolean))).toBe(language);
});

test('two or three titles are not enough, nor a small part of a big library', () => {
	expect([isGoodPart(3, 3), isGoodPart(5, 20), isGoodPart(5, 21), isGoodPart(0, 0)]).toEqual([false, true, false, false]);
});

test('it counts the titles in the other language and asks nothing to TMDB', async () => {
	const plugin = await start(notes(...ENGLISH, 'Drame', 'Action'));
	const details = vi.spyOn(plugin.tmdb, 'noteDetails');
	expect(offerOf(plugin).refresh()).toContain('6 titles are in English but you chose French.');
	expect(details).not.toHaveBeenCalled();
});

test('it works the other way too', async () => {
	const plugin = await start(notes(...Array<string>(5).fill('Comédie')), { language: 'en-GB' });
	expect(offerOf(plugin).refresh()).toContain('5 titles are in French but you chose English.');
});

test.each(['Update', 'No thanks'])('"%s" is an answer: it is not asked again, even after a restart', async answer => {
	const plugin = await start(notes(...ENGLISH));
	const open = vi.spyOn(plugin.navigator, 'openRefresh').mockImplementation(() => undefined);
	const offer = offerOf(plugin);
	offer.refresh();
	await offer.press(answer);
	expect(open).toHaveBeenCalledTimes(answer === 'Update' ? 1 : 0);
	await vi.waitFor(() => expect(offer.refresh()).toBe(''), { timeout: 60_000 });
	expect(plugin.settings.answeredLanguage).toBe('fr');
	expect(offerOf(plugin).refresh()).toBe('');
});

test('another language chosen later is another question', async () => {
	const plugin = await start(notes(...Array<string>(6).fill('Drame')), { answeredLanguage: 'fr' });
	const offer = offerOf(plugin);
	expect(offer.refresh()).toBe('');
	plugin.settings.language = 'en-US';
	expect(offer.refresh()).toContain('6 titles');
});

test('a note updated since is not counted any more', async () => {
	const plugin = await start(notes(...ENGLISH));
	const offer = offerOf(plugin);
	offer.refresh();
	const [first] = plugin.library.all();
	if (first) await plugin.library.notes.update(first, { Genre: 'Drame, Crime' });
	plugin.library.invalidate();
	expect(offer.refresh()).toContain('5 titles');
});

test.each([
	['without a key', { apiKey: '' }],
	['when the language is the same', { language: 'en-US' }],
	['for a language the genres do not tell', { language: 'de-DE' }],
	['when the update leaves the genres alone', { refreshSkipped: ['Genre'] }],
])('nothing is shown %s', async (_, settings) => {
	expect(offerOf(await start(notes(...ENGLISH), settings)).refresh()).toBe('');
});

test('a saga in two languages is one again once everything is updated', async () => {
	const plugin = await start({ 'Films/1.md': note(1, 'Drama', 'The Godfather Collection'), 'Films/2.md': note(2, 'Drame', 'Le Parrain - Saga') });
	const sagas = () => new Set(plugin.library.all().map(({ collection }) => collection));
	expect(sagas().size).toBe(2);
	vi.spyOn(plugin.tmdb, 'noteDetails').mockImplementation(async (_, id) => ({ id, title: `Film ${id}`, genres: [{ name: 'Drame' }], belongs_to_collection: { id: 230, name: 'Le Parrain - Saga' } }) as never);
	await plugin.updates.refreshAll(plugin.library.all());
	plugin.library.invalidate();
	expect(sagas().size).toBe(1);
	expect(plugin.library.all().map(({ status, watched }) => [status, watched.length])).toEqual([['Watched', 1], ['Watched', 1]]);
});
