import { ModuleModal } from '../../../core/modal';
import { Platform } from 'obsidian';
import { toRate } from '../domain/journal';
import type { Media } from '../domain/media';
import { outOf, RATINGS, ratingScale } from '../domain/rating';
import { formatDate, t } from '../i18n';
import type { ScreenModule } from '../module';
import { buttonLine } from './components';
import { renderDuelSide } from './duelModal';
import { starInput } from './stars';

// The titles seen without a rating, one after the other, or only the one that was chosen
export class RateModal extends ModuleModal {
	private queue: Media[] = [];
	private place = 0;
	private readonly ratings = new Map<string, number>();
	private isSaving = false;

	constructor(private readonly plugin: ScreenModule, private readonly only: Media | null = null) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(t(this.only ? 'rate' : 'rateSeen'));
		this.queue = this.only ? [this.only] : toRate(this.plugin.library.all());
		// Shift takes half a star off: 4 and Shift make 3.5
		// Out of 10, each key is a whole rating and 0 is 10
		// A number with decimals is typed
		if (ratingScale() === 'decimal') { /* No keys */ }
		else if (outOf() === 10) for (const rating of RATINGS) {
			this.scope.register([], String((rating * 2) % 10), event => this.press(event, () => this.rate(rating)));
		}
		else for (let star = 1; star <= 5; star++) {
			this.scope.register([], String(star), event => this.press(event, () => this.rate(star)));
			this.scope.register(['Shift'], String(star), event => this.press(event, () => this.rate(star - 0.5)));
		}
		this.scope.register([], 'ArrowRight', event => this.isTyping() || this.press(event, () => this.go(1)));
		this.scope.register([], 'ArrowLeft', event => this.isTyping() || this.press(event, () => this.go(-1)));
		this.render();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	// The arrows move in the number
	private isTyping(): boolean {
		return (this.contentEl.querySelector<HTMLInputElement>('.seen-and-noted-decimal:focus')?.value ?? '') !== '';
	}

	private press(event: KeyboardEvent, action: () => void): boolean {
		event.preventDefault();
		if (!event.repeat) action();
		return false;
	}

	private go(step: -1 | 1): void {
		const next = this.place + step;
		if (this.isSaving || next < 0 || next > this.queue.length) return;
		this.place = next;
		this.render();
	}

	private rate(rating: number | null): void {
		const media = this.queue[this.place];
		if (!media || this.isSaving) return;
		this.isSaving = true;
		void this.plugin.run(() => this.plugin.titles.setRating(media, rating, !this.only)).then(isDone => {
			this.isSaving = false;
			if (!isDone) return this.render();
			if (this.only) return this.close();
			if (rating !== null) this.ratings.set(media.path, rating);
			this.go(1);
		});
	}

	private render(): void {
		const { contentEl, plugin } = this;
		const media = this.queue[this.place];
		contentEl.empty();
		if (!media) return this.renderEnd();
		if (!this.only) contentEl.createEl('p', { cls: 'seen-and-noted-game-title', text: t('ratePlace', { place: this.place + 1, total: this.queue.length }) });
		renderDuelSide(contentEl.createDiv({ cls: 'seen-and-noted-duel is-alone' }), plugin, media, () => {
			this.close();
			plugin.navigator.openSheet({ kind: 'media', path: media.path });
		}, false);
		const last = media.watched[media.watched.length - 1];
		if (last && !media.isDateEstimated) contentEl.createDiv({ cls: 'seen-and-noted-game-line seen-and-noted-muted', text: t('seenOn', { date: formatDate(last) }) });
		starInput(contentEl.createDiv({ cls: 'seen-and-noted-rerate' }), plugin, this.ratings.get(media.path) ?? this.only?.rating ?? null, rating => { if (rating !== null || this.only) this.rate(rating); }, true);
		if (!this.only) buttonLine(contentEl)
			.addButton(button => button.setButtonText(t('back')).setDisabled(this.place === 0).onClick(() => this.go(-1)))
			.addButton(button => button.setButtonText(t('duelSkip')).onClick(() => this.go(1)));
		if (!Platform.isMobile) contentEl.createDiv({ cls: 'seen-and-noted-game-line seen-and-noted-muted', text: t(ratingScale() === 'decimal' ? 'rateKeysDecimal' : outOf() === 10 ? 'rateKeysTen' : 'rateKeys') });
		// On a phone the keyboard would hide the poster
		if (Platform.isMobile) return;
		const focus = () => contentEl.querySelector<HTMLElement>('.seen-and-noted-decimal')?.focus();
		focus();
		// Obsidian gives the focus to the first button once the window is open
		window.setTimeout(focus);
	}

	private renderEnd(): void {
		const { contentEl } = this;
		contentEl.createEl('p', { cls: 'seen-and-noted-game-title', text: this.queue.length === 0 ? t('rateNothing') : t('rateDone', { count: this.ratings.size }) });
		const setting = buttonLine(contentEl);
		if (this.queue.length > 0) setting.addButton(button => button.setButtonText(t('back')).onClick(() => this.go(-1)));
		setting.addButton(button => button.setButtonText(t('close')).setCta().onClick(() => this.close()));
	}
}
