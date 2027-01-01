import { expect, test, vi } from 'vitest';

vi.mock('obsidian', () => ({
	getLanguage: () => 'en',
	normalizePath: (path: string) => path,
	Events: class { trigger() { /* nobody listens */ } },
	TFile: class {},
	TFolder: class {},
}));
vi.stubGlobal('window', { setTimeout: () => 1, clearTimeout: () => undefined });

const { Library } = await import('../src/modules/screen/library');
const { DEFAULT_SETTINGS } = await import('../src/modules/screen/settings');

const note = (path: string, title: string) => ({ path, extension: 'md', stat: { ctime: 1, mtime: 1 }, frontmatter: { Title: title, Type: 'Movie', 'TMDB ID': 1, Rating: 4, rating_details: ['Music · 4/5'], tags: ['tvtracker', 'Movie'] } });

test('only the note that changed is read again', () => {
	const files = [note('Films/Heat.md', 'Heat'), note('Films/Ran.md', 'Ran')];
	const settings = { ...DEFAULT_SETTINGS, folder: 'Films' };
	const app = { vault: { getMarkdownFiles: () => files, getAbstractFileByPath: () => null }, metadataCache: { getFileCache: (file: typeof files[number]) => ({ frontmatter: file.frontmatter }) } };
	const library = new Library(app as never, () => settings, 'undo.json');
	const [heat, ran] = library.all();
	expect([heat?.title, ran?.title]).toEqual(['Heat', 'Ran']);

	const first = files[0]!;
	first.frontmatter = { ...first.frontmatter, Rating: 2 };
	library.invalidate();
	expect(library.all()[0]?.rating).toBe(2);
	expect(library.all()[1]).toBe(ran);

	first.path = 'Films/Heat 1995.md';
	library.invalidate();
	expect(library.all().map(({ path }) => path)).toEqual(['Films/Heat 1995.md', 'Films/Ran.md']);

	expect(library.all()[1]?.criteria).toEqual([{ name: 'Music', rating: 4 }]);
	settings.hiddenFeatures = ['ratings'];
	library.invalidate();
	expect(library.all().map(({ rating }) => rating)).toEqual([null, null]);
	expect(library.all()[1]?.criteria).toEqual([]);
});

// A screen drawn from what was read before would show it without a way to tell: every doubt reads again
test('the notes are read again when a setting may change what they say', () => {
	const files = [note('Films/Heat.md', 'Heat')];
	const settings = { ...DEFAULT_SETTINGS, folder: 'Films', hiddenFeatures: [] as typeof DEFAULT_SETTINGS.hiddenFeatures };
	const app = { vault: { getMarkdownFiles: () => files, getAbstractFileByPath: () => null }, metadataCache: { getFileCache: (file: typeof files[number]) => ({ frontmatter: file.frontmatter }) } };
	const library = new Library(app as never, () => settings, 'undo.json');
	const read = () => { library.invalidate(); return library.all()[0]; };
	const first = read();

	// How the screens show them
	Object.assign(settings, { sort: 'title', descending: false, libraryGroup: 'decade', libraryLayout: 'list', posterWidth: 90, filtersOpen: true, views: [{ name: 'Mine' }], cardInfo: [], listInfo: [], tabOrder: ['journal'] });
	expect(read()).toBe(first);

	// Changed in place, as the settings do
	settings.hiddenFeatures.push('ratings');
	const second = read();
	expect(second).not.toBe(first);
	expect(second?.rating).toBeNull();

	// One that nobody thought of
	Object.assign(settings, { addedLater: true });
	expect(read()).not.toBe(second);
});
