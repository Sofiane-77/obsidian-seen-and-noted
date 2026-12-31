
import { ModuleModal } from '../../../core/modal';
import type { Media } from '../domain/media';
import { startOf } from '../domain/started';
import { formatDate, ratingNumber, statusLabel, t } from '../i18n';
import type { ScreenModule } from '../module';
import { applyMerge, heaviest, planMerge, type MergePlan } from '../services/merger';
import { renderPoster } from './components';
import { propertyLabel, valueText } from './propertyText';

export function noteFacts(media: Media): string {
	const { rating, watched } = media;
	return [media.path, statusLabel(media.statusText), rating === null ? '' : t('stars', { rating: ratingNumber(rating) }), media.isDateEstimated ? '' : watched.map(formatDate).join(', ')].filter(Boolean).join(' · ');
}

// The user chooses the note that stays and sees what it receives before anything is written
export class MergeModal extends ModuleModal {
	private plan: MergePlan | null = null;
	private result!: HTMLElement;
	private apply!: HTMLButtonElement;
	private turn = 0;

	constructor(private readonly plugin: ScreenModule, private readonly group: Media[]) {
		super(plugin);
	}

	onOpen(): void {
		const { contentEl } = this;
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('mergeTitle'));
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('mergeHelp') });
		contentEl.createEl('h3', { text: t('mergeKeep'), attr: { id: 'seen-and-noted-merge-keep' } });
		const choices = contentEl.createDiv({ attr: { role: 'radiogroup', 'aria-labelledby': 'seen-and-noted-merge-keep' } });
		const boxes = this.group.map(media => {
			const row = choices.createEl('label', { cls: 'seen-and-noted-merge-choice' });
			const box = row.createEl('input', { type: 'radio', attr: { name: 'seen-and-noted-merge' } });
			box.addEventListener('change', () => void this.choose(media));
			renderPoster(row, this.plugin.posters.source(media, 'w185'), '');
			const text = row.createDiv({ cls: 'seen-and-noted-health-text' });
			text.createDiv({ cls: 'seen-and-noted-card-title', text: `${media.title} (${media.year ?? '—'})` });
			text.createDiv({ cls: 'seen-and-noted-facts', text: noteFacts(media) });
			return { media, box };
		});
		this.result = contentEl.createDiv({ cls: 'seen-and-noted-merge-result', attr: { 'aria-live': 'polite' } });
		const footer = contentEl.createDiv({ cls: 'modal-button-container' });
		footer.createEl('button', { text: t('close'), attr: { type: 'button' } }).addEventListener('click', () => this.close());
		this.apply = footer.createEl('button', { cls: 'mod-cta', text: t('merge'), attr: { type: 'button' } });
		this.apply.disabled = true;
		this.apply.addEventListener('click', () => {
			const { plan } = this;
			if (!plan) return;
			this.close();
			void this.plugin.run(() => applyMerge(this.plugin, plan));
		});
		void this.plugin.run(async () => {
			const first = await heaviest(this.plugin, this.group);
			// Already chosen by the user in the meantime
			const chosen = boxes.find(({ media }) => media === first);
			if (!chosen || boxes.some(({ box }) => box.checked)) return;
			chosen.box.checked = true;
			await this.choose(chosen.media);
		});
	}

	onClose(): void {
		this.turn++;
		this.contentEl.empty();
	}

	private async choose(kept: Media): Promise<void> {
		const turn = ++this.turn;
		this.plan = null;
		this.apply.disabled = true;
		await this.plugin.run(async () => {
			const plan = await planMerge(this.plugin, kept, this.group.filter(media => media !== kept));
			if (turn !== this.turn) return;
			this.plan = plan;
			this.apply.disabled = false;
			this.render(plan);
		});
	}

	private render({ changes, differs, before, texts, linked }: MergePlan): void {
		const { result } = this;
		result.empty();
		result.createEl('h3', { text: t('mergeGets') });
		const start = startOf(before);
		// The start day goes to a viewing, told in its line
		const isStartKept = start !== null && !changes['started'] && valueText('watch_notes', changes['watch_notes']).includes(t('change.started', { date: formatDate(start) }));
		const names = Object.keys(changes).filter(name => name !== 'started' || !isStartKept);
		if (names.length > 0) {
			const lines = result.createEl('dl');
			for (const name of names) {
				lines.createEl('dt', { text: propertyLabel(name) });
				const line = lines.createEl('dd');
				const [old, next] = [valueText(name, before[name]), valueText(name, changes[name])];
				if (old !== '—') line.createDiv({ cls: 'seen-and-noted-muted', text: t('valueBefore', { value: old }) });
				line.createDiv({ text: old === '—' ? next : t('valueAfter', { value: next }) });
			}
		}
		if (texts.length > 0) result.createEl('p', { text: t('mergeText') });
		if (linked.length > 0) result.createEl('p', { text: t('mergeLinks', { count: linked.length }) });
		if (names.length + texts.length + linked.length === 0) result.createEl('p', { text: t('mergeNothing') });
		if (differs.length === 0) return;
		result.createEl('h3', { text: t('mergeDiffers') });
		result.createEl('p', { cls: 'seen-and-noted-muted', text: t('mergeDiffersHelp') });
		const lines = result.createEl('dl');
		for (const { name, kept, other } of differs) {
			lines.createEl('dt', { text: propertyLabel(name) });
			const line = lines.createEl('dd');
			line.createDiv({ text: t('mergeStays', { value: valueText(name, kept) }) });
			line.createDiv({ cls: 'seen-and-noted-muted', text: t('mergeLeaves', { value: valueText(name, other) }) });
		}
	}
}
