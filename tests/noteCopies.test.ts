// A note that Obsidian was writing when it closed: its text comes back, and nothing that someone else wrote is lost
import type { App, TFile } from 'obsidian';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { isCutShort } from '../src/modules/screen/domain/cutShort';
import { Journal } from '../src/modules/screen/services/journal';
import { NoteCopies } from '../src/modules/screen/services/noteCopies';
import { notices } from './support/obsidian';
import { FOLDER, startPlugin, stopPlugin } from './support/plugin';
import { FakeVault } from './support/vault';

const HEAT = 'Films/Heat.md', RAN = 'Films/Ran.md';
const COPIES = `${FOLDER}/undo-copies.jsonl`;
const NOW = new Date('2027-01-15T12:00:00Z').getTime();
const note = (title: string, rating = 0) => `---\nTitle: ${title}\nType: Movie\nTMDB ID: 949\nStatus: Watchlist\nRating: ${rating}\ntags:\n  - tvtracker\n---\nMy words\nMore words\n`;
const line = (copy: object) => JSON.stringify({ copy: { id: 1, path: HEAT, at: NOW, text: note('Heat'), ...copy } });
const saved = (...lines: string[]) => [JSON.stringify({ date: new Date(NOW).toISOString(), isMore: false }), ...lines].join('\n');

beforeEach(() => { vi.useFakeTimers({ now: NOW }); vi.spyOn(console, 'warn').mockImplementation(() => undefined); });
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('a text that was cut', () => {
	const text = note('Heat'), next = `${text}added\n`;
	test.each([
		['empty', '', true],
		['zeros after a power cut', '\0\0\0\0', true],
		['zeros at the end', `${text.slice(0, 90)}\0\0`, true],
		['cut in its properties', text.slice(0, 30), true],
		['cut in its text', note('Heat', 5).replace('More words\n', ''), true],
		['not written yet', text, false],
		['written to the end', note('Heat', 5), false],
		['written to, then completed by the user', `${note('Heat', 5)}And more\n`, false],
		['changed by the user', note('Heat').replace('My words', 'Your words'), false],
	])('properties: %s', (_, now, isCut) => expect(isCutShort(now, { text })).toBe(isCut));
	test.each([
		['half of what it becomes', next.slice(0, 60), true],
		['all of it', next, false],
		['something else', 'Something else', false],
	])('text: %s', (_, now, isCut) => expect(isCutShort(now, { text, next })).toBe(isCut));
	test('a note that was empty has lost nothing', () => expect(isCutShort('', { text: '\n' })).toBe(false));
});

describe('when Obsidian opens again', () => {
	async function opened(content: string, copies: string, later = 0) {
		const vault = new FakeVault({ [HEAT]: content });
		vault.at(HEAT).stat.mtime = NOW + later;
		vault.setFile(COPIES, copies);
		const plugin = await startPlugin(vault, { folder: 'Films' });
		await vi.advanceTimersByTimeAsync(10);
		return { vault, plugin };
	}

	test('an emptied note gets its text back, and the user is told', async () => {
		const { vault } = await opened('', saved(line({})));
		expect(vault.text(HEAT)).toBe(note('Heat'));
		expect(notices.some(({ messageEl }) => messageEl.textContent.includes('The text is back: Heat'))).toBe(true);
		expect(vault.file(COPIES)).toBeUndefined();
	});

	test.each([
		['emptied by the user later', '', saved(line({})), 120_000],
		['emptied by the user once it was written', '', saved(line({}), '{"done":1}'), 0],
		['written to the end', note('Heat', 5), saved(line({})), 0],
		['rewritten by the user', 'All new', saved(line({})), 0],
		['its copy was cut too: the write had not begun', note('Heat', 2), `${saved()}\n{"copy":{"id":1,"pa`, 0],
	])('a note is left alone: %s', async (_, content, copies, later) => {
		const { vault } = await opened(content, copies, later);
		expect(vault.text(HEAT)).toBe(content);
		expect(vault.file(COPIES)).toBeUndefined();
	});

	test('the last of two copies is the one that comes back', async () => {
		const { vault } = await opened('', saved(line({}), '{"done":1}', line({ id: 2, text: note('Heat', 4) })));
		expect(vault.text(HEAT)).toBe(note('Heat', 4));
	});

	test('a note that is gone does not come back', async () => {
		const { vault } = await opened(note('Heat'), saved(line({ path: RAN })));
		expect(vault.paths).toEqual([HEAT]);
	});

	test('a note that cannot be repaired now is repaired the next time', async () => {
		const vault = new FakeVault({ [HEAT]: '', [RAN]: '' });
		for (const path of [HEAT, RAN]) vault.at(path).stat.mtime = NOW;
		vault.setFile(COPIES, saved(line({}), line({ id: 2, path: RAN, text: note('Ran') })));
		const { vault: files } = vault.app, write = files.process.bind(files);
		const locked = vi.spyOn(files, 'process').mockImplementation(async (file: TFile, change) => { if (file.path === HEAT) throw new Error('Locked'); return write(file, change); });
		const first = await startPlugin(vault, { folder: 'Films' });
		await vi.advanceTimersByTimeAsync(10);
		// The other one does not wait, and what is written meanwhile does not remove the copy
		expect([vault.text(HEAT), vault.text(RAN)]).toEqual(['', note('Ran')]);
		await first.library.notes.update({ path: RAN }, { Rating: 3 });
		await vi.advanceTimersByTimeAsync(5000);
		stopPlugin(first);
		locked.mockRestore();
		await startPlugin(vault);
		await vi.advanceTimersByTimeAsync(10);
		expect(vault.text(HEAT)).toBe(note('Heat'));
		expect(vault.properties(RAN)['Rating']).toBe(3);
	});
});

describe('while a note is written', () => {
	const open = () => {
		const vault = new FakeVault({ [HEAT]: note('Heat') });
		return { vault, copies: new NoteCopies((vault.app as App).vault, 'copies.jsonl', new Journal(vault.app.vault.adapter, 'operation.jsonl'), work => work) };
	};

	test('its text is on the disk first, and the file goes away after', async () => {
		const { vault, copies } = open();
		let kept: string | undefined;
		await copies.during(HEAT, { text: 'Old' }, async () => { kept = vault.file('copies.jsonl'); });
		expect(kept).toContain('"text":"Old"');
		await vi.advanceTimersByTimeAsync(1100);
		expect(vault.file('copies.jsonl')).toBeUndefined();
	});

	test('a full disk that emptied the note: it is repaired at once and the error is told', async () => {
		const { vault, copies } = open();
		await expect(copies.during(HEAT, { text: note('Heat') }, async () => { vault.write(HEAT, ''); throw new Error('Disk full'); })).rejects.toThrow('Disk full');
		expect(vault.text(HEAT)).toBe(note('Heat'));
	});

	test('a copy that the disk refuses does not stop the write', async () => {
		const { vault, copies } = open();
		vi.spyOn(vault.app.vault.adapter, 'write').mockRejectedValue(new Error('Refused'));
		expect(await copies.during(HEAT, { text: 'Old' }, async () => 'written')).toBe('written');
	});

	test('the copies go away at once when the module stops', async () => {
		const { vault, copies } = open();
		await copies.during(HEAT, { text: 'Old' }, async () => undefined);
		copies.stop();
		await vi.advanceTimersByTimeAsync(0);
		expect(vault.file('copies.jsonl')).toBeUndefined();
	});

	describe('with the copies of the next notes made at the same time', () => {
		const both = async () => {
			const { vault, copies } = open();
			await vault.app.vault.create(RAN, `${note('Ran')}added\n`);
			copies.foresee([HEAT, RAN]);
			await copies.during(HEAT, { text: note('Heat') }, async () => undefined);
			return { vault, copies, reopened: () => new NoteCopies((vault.app as App).vault, 'copies.jsonl', new Journal(vault.app.vault.adapter, 'operation.jsonl'), work => work).recover() };
		};

		test('the next note is written without another trip to the disk', async () => {
			const { vault, copies, reopened } = await both();
			const added = vi.spyOn(vault.app.vault.adapter, 'append');
			void copies.during(RAN, { text: vault.text(RAN) }, async () => { vault.write(RAN, ''); return new Promise(() => {}); });
			await vi.advanceTimersByTimeAsync(10);
			expect(added).not.toHaveBeenCalled();
			expect(await reopened()).toEqual([RAN]);
			expect(vault.text(RAN)).toBe(`${note('Ran')}added\n`);
		});

		test('what the user wrote since that copy is what comes back', async () => {
			const { vault, copies, reopened } = await both();
			const mine = `${note('Ran')}By hand\n`;
			vault.write(RAN, mine);
			void copies.during(RAN, { text: mine }, async () => { vault.write(RAN, ''); return new Promise(() => {}); });
			await vi.advanceTimersByTimeAsync(10);
			await reopened();
			expect(vault.text(RAN)).toBe(mine);
		});

		test('a text made shorter on purpose stays so', async () => {
			const { vault, copies, reopened } = await both();
			await copies.during(RAN, { text: vault.text(RAN), next: note('Ran') }, async () => { vault.write(RAN, note('Ran')); });
			expect(await reopened()).toEqual([]);
			expect(vault.text(RAN)).toBe(note('Ran'));
		});
	});
});
