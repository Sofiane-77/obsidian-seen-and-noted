import { describe, expect, it } from 'vitest';
import { parseItems } from '../src/modules/screen/domain/lists';
import { linkedTitle, parseSharedList, toPlainText, writeShared, type SharedList } from '../src/modules/screen/domain/shareList';

const item = (title: string, year: string, id: number | null = null, comment = '', type: 'Movie' | 'Series' = 'Movie') => ({ title, year, type: id === null ? null : type, id, comment });
const list: SharedList = { name: 'Best thrillers', isRanked: true, items: [item('Heat', '1995', 949, 'the best heist'), item('Fargo', '2014', 60622, '', 'Series'), item('12 Angry Men', '1957', 389), item('Unknown', '')] };

describe('sharing a list', () => {
	it.each([true, false])('comes back the same (ranked: %s)', isRanked => {
		expect(parseSharedList(writeShared({ ...list, isRanked }))).toEqual({ ...list, isRanked });
	});
	it('reads what apps and people do to the text', () => {
		const text = '**Best thrillers**\r\n1) Heat (1995) - <https://www.themoviedb.org/movie/949-heat?language=fr>\r\n\r\n2) Zodiac (2007) : great\r\nSent from my phone';
		expect(parseSharedList(text)).toEqual({ name: 'Best thrillers', isRanked: true, items: [item('Heat', '1995', 949), item('Zodiac', '2007', null, 'great')] });
	});
	it('reads titles without any marker', () => {
		expect(parseSharedList('Heat\nSe7en\n2001: A Space Odyssey')).toEqual({ name: '', isRanked: false, items: [item('Heat', ''), item('Se7en', ''), item('2001: A Space Odyssey', '')] });
		expect(parseSharedList('To watch:\nHeat\nRan')).toMatchObject({ name: 'To watch', items: [{ title: 'Heat' }, { title: 'Ran' }] });
		expect(parseSharedList('Heat')).toMatchObject({ name: '', items: [{ title: 'Heat' }] });
	});
	it('reads the text of the note itself', () => {
		const note = '---\nseen-and-noted: list\nranked: true\n---\n\n1. [[Films/Heat (TMDB-M949)|Heat]] the best heist\n2. [Ran (1985)](https://www.themoviedb.org/movie/11645)\n';
		expect(parseSharedList(note)).toEqual({ name: '', isRanked: true, items: [item('Heat', '', 949, 'the best heist'), item('Ran', '1985', 11645)] });
	});
	it('keeps a title once, and nothing from an empty text', () => {
		expect(parseSharedList('- Heat (1995)\n- heat (1995)\n- Heat – https://www.themoviedb.org/movie/949').items).toHaveLength(2);
		expect(parseSharedList(' \n\n').items).toEqual([]);
	});
	it('lets nothing run or link in the note', () => {
		const [found] = parseSharedList('- Heat (1995) – https://www.themoviedb.org/movie/949 – `$= dv.x()` ![[Secret]] <img src=x> <% tp %> #tag').items;
		expect(found?.comment).not.toMatch(/[`<>[\]|]|%|#/);
		expect(parseSharedList('- Ran (1985) – see [[Secret]]').items).toEqual([item('Ran', '1985', null, 'see Secret')]);
		expect(toPlainText('a [[b|c]] {{d}}')).toBe('a bc d');
	});
});

describe('a title outside the library', () => {
	it('is part of a list when it links to TMDB', () => {
		const [ran, ...others] = parseItems('- [Ran (1985)](https://www.themoviedb.org/movie/11645) so red\n- [site](https://example.com)\n');
		expect(ran).toMatchObject({ name: 'Ran (1985)', comment: 'so red', link: 'https://www.themoviedb.org/movie/11645' });
		expect(others).toEqual([]);
	});
	it('is known by an address or the name of its note', () => {
		expect(linkedTitle('https://www.themoviedb.org/tv/60622')).toEqual({ type: 'Series', id: 60622 });
		expect(linkedTitle('Films/Fargo (TMDB-TV60622).md')).toEqual({ type: 'Series', id: 60622 });
		expect([linkedTitle('Heat'), linkedTitle('https://example.com')]).toEqual([null, null]);
	});
});
