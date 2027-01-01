import { Notice } from 'obsidian';
import type { Media } from '../domain/media';
import type { PastStep } from './history';
import { notBack, takeBack } from './takeBack';
import { t } from '../i18n';
import type { ScreenModule } from '../module';

export interface Change {
	id: string;
	// “Heat · 4 ★”
	label: string;
	at: number;
	// False: nothing left to put back, the note was changed since or is gone. A text: what to say instead.
	undo: () => Promise<boolean | string>;
	// Said once it is undone, when “Undone: …” would not read well
	undone?: string;
	// The title alone, for the same reason
	name?: string;
	// The note it is about, and the way back that can be written in a file
	path?: string;
	steps?: PastStep[];
}

// toRate: just seen, the stars are in the message
// inBatch: made by the operation on several titles, undone with it
interface Options extends Pick<Change, 'undone' | 'name' | 'path' | 'steps'> { isQuiet?: boolean; always?: boolean; toRate?: Media | null; inBatch?: boolean }

const KEPT = 20;
const SHOWN = 7000;
// Time to think of a rating
const SHOWN_RATING = 12_000;

// The last things done by hand, one by one. Bulk changes have their own file, which outlives Obsidian.
type ChangesNeeds = Pick<ScreenModule, 'describeError' | 'history' | 'library' | 'run' | 'shows' | 'stopped' | 'titles' | 'track'>;

// Stars to rate with, drawn where asked
export type Stars = (holder: HTMLElement, onChange: (rating: number | null) => void) => void;

export class Changes {
	private readonly stack: Change[] = [];
	private notice: Notice | null = null;
	// Filled while several titles are changed at once
	private group: Change[] | null = null;
	private count = 0;

	constructor(private readonly plugin: ChangesNeeds, private readonly stars: Stars) {}

	last(): Change | undefined {
		return this.stack[this.stack.length - 1];
	}

	find(id: string): Change | undefined {
		return this.stack.find(change => change.id === id);
	}

	// quiet: the window has its own way back. always: worth a message even without the button.
	record(label: string, undo: () => Promise<boolean | string>, { isQuiet = false, always = false, undone, name, path, steps, toRate = null, inBatch = false }: Options = {}): void {
		const change: Change = { id: `${Date.now().toString(36)}-${++this.count}`, label, at: Date.now(), undo, undone, name, path, steps };
		if (this.group && inBatch) return void this.group.push(change);
		this.stack.push(change);
		void this.plugin.track(this.plugin.history.add(change));
		if (this.stack.length > KEPT) this.stack.shift();
		if (isQuiet) return;
		const hasButton = this.plugin.shows('undoNotice');
		if (!hasButton && !always && !toRate) return;
		if (this.plugin.stopped.aborted) return;
		// Only the last one: ticking ten episodes must not fill the screen
		this.notice?.hide();
		const notice = this.notice = new Notice(hasButton || toRate ? createFragment(fragment => {
			const row = fragment.createDiv({ cls: 'seen-and-noted-notice' });
			row.createSpan({ text: label });
			if (hasButton) row.createEl('button', { text: t('undoButton'), attr: { type: 'button' } })
				.addEventListener('click', () => void this.undo(change));
		}) : label, toRate ? 0 : SHOWN);
		if (hasButton || toRate) notice.messageEl.addClass('seen-and-noted-message');
		if (toRate) this.addStars(notice, toRate);
	}

	// One click and it is rated. Left alone, it goes away like the others.
	private addStars(notice: Notice, media: Media): void {
		const { plugin } = this;
		const holder = notice.messageEl.createDiv({ cls: 'seen-and-noted-notice-rate' });
		// A touch between two stars must not close the message
		holder.addEventListener('click', event => event.stopPropagation());
		holder.createSpan({ text: t('yourRating') });
		this.stars(holder, rating => {
			window.clearTimeout(timer);
			notice.hide();
			const now = plugin.library.at(media.path);
			if (rating !== null && now) void plugin.run(() => plugin.titles.setRating(now, rating));
		});
		let timer = 0;
		const wait = () => {
			window.clearTimeout(timer);
			timer = window.setTimeout(() => {
				// Something is being typed
				if (holder.contains(holder.doc.activeElement)) wait();
				else notice.hide();
			}, SHOWN_RATING);
		};
		notice.messageEl.addEventListener('pointerenter', () => window.clearTimeout(timer));
		notice.messageEl.addEventListener('pointerleave', wait);
		wait();
	}

	// The changes made by this action are undone together
	async together(label: (count: number) => string, action: () => Promise<void>): Promise<void> {
		const group: Change[] = this.group = [];
		try {
			await action();
		} finally {
			this.group = null;
		}
		const { length: total } = group;
		if (total === 0) return;
		const text = label(total);
		const done = new Set<Change>();
		this.record(text, async () => {
			this.plugin.library.notes.foresee(group.flatMap(({ path }) => path ?? []).reverse());
			const { failed } = await takeBack(group.filter(change => !done.has(change)), ({ path }) => [path], async change => { if (await change.undo() !== false) done.add(change); });
			if (failed.length > 0) throw notBack(failed, error => this.plugin.describeError(error));
			const { size: count } = done;
			return count === total || (count > 0 && t('undoneSome', { count, total }));
		}, { always: true, name: text, steps: group.every(({ steps }) => steps !== undefined) ? group.flatMap(({ steps }) => steps ?? []) : undefined });
	}

	async undo(change = this.last()): Promise<void> {
		if (!change) return;
		const { history } = this.plugin;
		const known = this.find(change.id);
		// From its message, clicked twice. One of the history is no longer here.
		if (known ? known !== change : !history.isWaiting(change.id)) return;
		const place = known ? this.stack.indexOf(known) : -1;
		if (known) this.stack.splice(place, 1);
		this.hide();
		await this.plugin.run(async () => {
			const isDone = await change.undo().catch((error: unknown) => {
				// Not taken back: it can be asked again
				if (known) this.stack.splice(place, 0, known);
				throw error;
			});
			history.mark(change.id, isDone === false ? 'late' : 'undone');
			this.notice = new Notice(typeof isDone === 'string' ? isDone : isDone ? change.undone ?? t('undoneOne', { name: change.label }) : t('undoTooLate', { name: change.name ?? change.label }));
		});
	}

	hide(): void {
		this.notice?.hide();
		this.notice = null;
	}
}
