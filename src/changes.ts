import { Notice } from 'obsidian';
import { t } from './i18n';
import type SeenAndNotedPlugin from './main';

export interface Change {
	// “Heat · 4 ★”
	label: string;
	at: number;
	// False: nothing left to put back, the note was changed since or is gone. A text: what to say instead.
	undo: () => Promise<boolean | string>;
	// Said once it is undone, when “Undone: …” would not read well
	undone?: string;
	// The title alone, for the same reason
	name?: string;
}

interface Options extends Pick<Change, 'undone' | 'name'> { isQuiet?: boolean; always?: boolean }

const KEPT = 20;
const SHOWN = 7000;

// The last things done by hand, one by one. Bulk changes have their own file, which outlives Obsidian.
export class Changes {
	private readonly stack: Change[] = [];
	private notice: Notice | null = null;
	// Filled while several titles are changed at once
	private group: Change[] | null = null;

	constructor(private readonly plugin: SeenAndNotedPlugin) {}

	last(): Change | undefined {
		return this.stack[this.stack.length - 1];
	}

	// quiet: the window has its own way back. always: worth a message even without the button.
	record(label: string, undo: () => Promise<boolean | string>, { isQuiet = false, always = false, undone, name }: Options = {}): void {
		const change: Change = { label, at: Date.now(), undo, undone, name };
		if (this.group) return void this.group.push(change);
		this.stack.push(change);
		if (this.stack.length > KEPT) this.stack.shift();
		if (isQuiet) return;
		const hasButton = this.plugin.shows('undoNotice');
		if (!hasButton && !always) return;
		// Only the last one: ticking ten episodes must not fill the screen
		this.notice?.hide();
		this.notice = new Notice(hasButton ? createFragment(fragment => {
			const row = fragment.createDiv({ cls: 'seen-and-noted-notice' });
			row.createSpan({ text: label });
			row.createEl('button', { text: t('undoButton'), attr: { type: 'button' } })
				.addEventListener('click', () => void this.undo(change));
		}) : label, SHOWN);
		if (hasButton) this.notice.messageEl.addClass('seen-and-noted-message');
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
		this.record(text, async () => {
			let count = 0;
			for (const change of group.reverse()) if (await change.undo() !== false) count++;
			return count === total || (count > 0 && t('undoneSome', { count, total }));
		}, { always: true, name: text });
	}

	async undo(change = this.last()): Promise<void> {
		const place = change ? this.stack.indexOf(change) : -1;
		if (!change || place < 0) return;
		this.stack.splice(place, 1);
		this.hide();
		await this.plugin.run(async () => {
			const isDone = await change.undo();
			this.notice = new Notice(typeof isDone === 'string' ? isDone : isDone ? change.undone ?? t('undoneOne', { name: change.label }) : t('undoTooLate', { name: change.name ?? change.label }));
		});
	}

	hide(): void {
		this.notice?.hide();
		this.notice = null;
	}
}
