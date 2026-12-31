import type { DataAdapter } from 'obsidian';
import { beforeEach, describe, expect, test } from 'vitest';
import { JsonFile, type Unreadable } from '../src/modules/screen/services/jsonFile';

const PATH = 'plugin/history.json';
const COPY = 'plugin/history-damaged.json';
const LATEST = 'plugin/history-damaged-latest.json';
const bytes = (text: string) => new TextEncoder().encode(text);

// A disk that can refuse or spoil what is asked
class Disk {
	readonly files = new Map<string, Uint8Array>();
	refuses: (action: 'read' | 'write', path: string) => boolean = () => false;
	spoils = false;

	private check(action: 'read' | 'write', path: string): void {
		if (this.refuses(action, path)) throw new Error('Disk');
	}

	exists = async (path: string) => this.files.has(path);
	readBinary = async (path: string) => {
		this.check('read', path);
		return (this.files.get(path) as Uint8Array).slice().buffer;
	};
	writeBinary = async (path: string, data: ArrayBuffer) => {
		this.check('write', path);
		this.files.set(path, new Uint8Array(data.slice(0, this.spoils ? 1 : data.byteLength)));
	};
	write = async (path: string, text: string) => {
		this.check('write', path);
		this.files.set(path, bytes(text));
	};
	remove = async (path: string) => { this.files.delete(path); };
	text = (path: string) => this.files.has(path) ? new TextDecoder().decode(this.files.get(path)) : undefined;
}

let disk: Disk;
let told: Unreadable[];
let file: JsonFile<{ items: number[] }>;
beforeEach(() => {
	disk = new Disk();
	told = [];
	file = new JsonFile(disk as unknown as DataAdapter, PATH, value => typeof value === 'object' && value !== null && 'items' in value, found => told.push(found));
});
const damaged = (text = '{"items": [1,') => disk.files.set(PATH, bytes(text));

describe('a file of the plugin', () => {
	test('absent, it says nothing and is written', async () => {
		expect(await file.read()).toBeNull();
		expect(await file.write({ items: [1] })).toBe(true);
		expect(await file.read()).toEqual({ items: [1] });
		expect(told).toEqual([]);
	});

	test('saved by an editor with a mark at its start, it is read', async () => {
		damaged('\uFEFF{"items":[2]}');
		expect(await file.read()).toEqual({ items: [2] });
	});

	test.each(['{"items": [1,', 'null', '[]', '{"other":1}'])('holding %s, it is copied and said once', async text => {
		damaged(text);
		expect(await file.read()).toBeNull();
		expect(await file.read()).toBeNull();
		expect(disk.text(COPY)).toBe(text);
		expect(disk.text(PATH)).toBe(text);
		expect(told).toEqual([{ name: 'history.json', copy: COPY }]);
	});

	test('the copy is the same to the byte', async () => {
		const spoiled = new Uint8Array([123, 255, 254, 0, 34]);
		disk.files.set(PATH, spoiled);
		await file.write({ items: [] });
		expect(disk.files.get(COPY)).toEqual(spoiled);
	});

	test('it is copied before being written over, even without being read first', async () => {
		damaged();
		expect(await file.write({ items: [3] })).toBe(true);
		expect(disk.text(COPY)).toBe('{"items": [1,');
		expect(disk.text(PATH)).toBe('{"items":[3]}');
	});

	test('two copies at most: the first one and the latest', async () => {
		for (const text of ['{a', '{b', '{c']) {
			damaged(text);
			await file.write({ items: [] });
		}
		expect(disk.text(COPY)).toBe('{a');
		expect(disk.text(LATEST)).toBe('{c');
		expect([...disk.files.keys()]).toEqual([PATH, COPY, LATEST]);
		expect(told.map(({ copy }) => copy)).toEqual([COPY, LATEST, LATEST]);
	});

	test('damaged again the same way, it is not copied twice', async () => {
		for (const text of ['{a', '{a']) {
			damaged(text);
			await file.write({ items: [] });
		}
		expect(disk.text(LATEST)).toBeUndefined();
		expect(told).toHaveLength(1);
	});

	test('emptied, the older copy stays', async () => {
		damaged();
		await file.read();
		damaged('');
		expect(await file.write({ items: [] })).toBe(true);
		expect(disk.text(COPY)).toBe('{"items": [1,');
	});

	test.each([
		['the copy cannot be written', () => { disk.refuses = (action, path) => action === 'write' && path === COPY; }],
		['the copy comes out cut', () => { disk.spoils = true; }],
		['the file cannot be opened', () => { disk.refuses = (action, path) => action === 'read' && path === PATH; }],
	])('when %s, nothing is written over it', async (_, fail) => {
		damaged();
		fail();
		expect(await file.read()).toBeNull();
		expect(await file.write({ items: [] })).toBe(false);
		expect(disk.text(PATH)).toBe('{"items": [1,');
		// Nothing half made is left
		expect(disk.text(COPY)).toBeUndefined();
		expect(told).toEqual([{ name: 'history.json', copy: null }]);
		// The next time it works, the copy is made and the file is used again
		disk.refuses = () => false;
		disk.spoils = false;
		expect(await file.write({ items: [4] })).toBe(true);
		expect(disk.text(COPY)).toBe('{"items": [1,');
	});

	test('a real error of writing is not hidden', async () => {
		disk.refuses = action => action === 'write';
		await expect(file.write({ items: [] })).rejects.toThrow('Disk');
		disk.refuses = () => false;
		expect(await file.write({ items: [] })).toBe(true);
	});

	test('writes asked together end with the last one', async () => {
		await Promise.all([1, 2, 3].map(number => file.write({ items: [number] })));
		expect(disk.text(PATH)).toBe('{"items":[3]}');
	});
});
