import { describe, expect, it } from 'vitest';
import { kept, markOf, packEntry, readHistory, unpackEntry, withRenamed, type HistoryItem } from '../src/modules/screen/domain/history';
import { isTooOld, KEPT_DAYS, smallDetails, toForget } from '../src/modules/screen/domain/offline';
import type { TmdbDetails } from '../src/modules/screen/domain/properties';
import { TmdbClient } from '../src/modules/screen/providers/tmdb';
import { parseWidget } from '../src/modules/screen/domain/widget';

const DAY = 86_400_000;
const NOW = 1000 * DAY;

describe('the history', () => {
	const entry = { path: 'a.md', before: { Rating: 4 }, after: { Rating: undefined } };
	const item = (id: string, path = 'a.md'): HistoryItem => ({ id, at: 1, label: 'x', path, steps: [{ kind: 'note', entry: { ...entry, path } }] });
	it('remembers a property that was removed, once in a file', () => {
		const read = unpackEntry(JSON.parse(JSON.stringify(packEntry(entry))) as typeof entry);
		expect(Object.keys(read.after)).toEqual(['Rating']);
		expect(read).toEqual(entry);
		expect(read).not.toHaveProperty('removed');
		const plain = { path: 'a.md', before: {}, after: { Rating: 3 } };
		expect(packEntry(plain)).toBe(plain);
	});
	it('leaves out only the lines it cannot read', () => {
		const items = readHistory({ items: [item('1'), null, { id: '2' }, { ...item('3'), steps: [{ kind: 'note' }] }, item('4')] });
		expect(items.map(({ id }) => id)).toEqual(['1', '4']);
		expect(readHistory('x')).toEqual([]);
		expect(readHistory({ items: 'x' })).toEqual([]);
	});
	it('follows a renamed note', () => {
		const next = withRenamed([item('1'), item('2', 'b.md')], 'a.md', 'c.md');
		expect(next?.map(({ path }) => path)).toEqual(['c.md', 'b.md']);
		expect(next?.[0]?.steps[0]).toMatchObject({ entry: { path: 'c.md' } });
		expect(withRenamed([item('1')], 'z.md', 'c.md')).toBeNull();
	});
	it('keeps the last ones and tells two texts apart', () => {
		expect(kept([1, 2, 3], 2)).toEqual([2, 3]);
		expect(kept([1, 2], 0)).toEqual([2]);
		expect(markOf('a')).toBe(markOf('a'));
		expect(markOf('ab')).not.toBe(markOf('ba'));
	});
});

describe('offline sheets', () => {
	it('forget what is old, then what is too much', () => {
		expect(isTooOld(NOW - (KEPT_DAYS + 1) * DAY, NOW)).toBe(true);
		expect(isTooOld(NOW - DAY, NOW)).toBe(false);
		const all = [{ key: 'old', at: 0, isMain: true }, { key: 'a', at: NOW - 3, isMain: true }, { key: 'b', at: NOW - 2, isMain: true }, { key: 's', at: NOW - 9, isMain: false }];
		expect(toForget(all, 1, NOW)).toEqual(['old', 'a']);
	});
	it('keep a sheet small', () => {
		const people = Array.from({ length: 200 }, (_, id) => ({ id, name: `P${id}`, character: '', profile_path: null }));
		const small = smallDetails({ id: 1, credits: { cast: people, crew: [{ id: 1, name: 'D', job: 'Director' }, { id: 2, name: 'G', job: 'Gaffer' }] }, 'watch/providers': { results: { FR: { flatrate: [{ provider_name: 'X' }] }, US: { flatrate: [] } } } } as unknown as TmdbDetails, 'FR');
		expect(small.credits?.cast).toHaveLength(80);
		expect(small.credits?.crew).toHaveLength(1);
		expect(Object.keys(small['watch/providers']?.results ?? {})).toEqual(['FR']);
	});
	it('take the place of TMDB only when it cannot be reached', async () => {
		const saved = new Map<string, { at: number; data: unknown }>();
		let isDown = false;
		let isOn = true;
		const make = () => new TmdbClient(() => isDown ? Promise.reject(new Error('net')) : Promise.resolve({ status: 200, headers: {}, json: { id: 1, title: 'Heat', overview: 'x' } }), () => ({ apiKey: 'secret', language: 'fr-FR' }), () => Promise.resolve(), {
			isOn: () => isOn, has: key => Promise.resolve(saved.has(key)), get: key => Promise.resolve(saved.get(key) ?? null), put: (key, data) => { saved.set(key, { at: 5, data }); return Promise.resolve(); },
		});
		const first = make();
		expect(first.keptOn(await first.details('Movie', 1, true))).toBeNull();
		await Promise.resolve();
		expect(saved.size).toBe(1);
		expect(JSON.stringify([...saved])).not.toContain('secret');
		isDown = true;
		const second = make();
		const copy = await second.details('Movie', 1, true);
		expect(copy.title).toBe('Heat');
		expect(second.keptOn(copy)).toBe(5);
		await expect(make().details('Movie', 2, true)).rejects.toThrow();
		// Asked by something that must have today's answer
		await expect(make().details('Movie', 1, true, false)).rejects.toThrow();
		isOn = false;
		await expect(make().details('Movie', 1, true)).rejects.toThrow();
	});
});

it('knows the squares of a show in a note, in both languages', () => {
	expect(parseWidget('show: grid\ntitle: Dark').show).toBe('grid');
	expect(parseWidget('afficher: grille').show).toBe('grid');
});
