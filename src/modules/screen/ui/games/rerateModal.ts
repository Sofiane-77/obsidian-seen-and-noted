import { ModuleModal } from '../../../../core/modal';
import { Setting } from 'obsidian';
import { oldRatings, shuffle } from '../../domain/games';
import type { Media } from '../../domain/media';
import { ratingNumber, ratingText, t } from '../../i18n';
import type { ScreenModule } from '../../module';
import { buttonLine } from '../components';
import { renderDuelSide } from '../duelModal';
import { starInput } from '../stars';

// The only game that can write in a note, and only when the new rating is chosen
export class RerateModal extends ModuleModal {
	private waiting: Media[] = [];

	constructor(private readonly plugin: ScreenModule) {
		super(plugin);
	}

	onOpen(): void {
		const { library } = this.plugin;
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(t('feature.rerate'));
		this.waiting = shuffle(oldRatings(library.all(), media => library.createdAt(media), Date.now()));
		this.render();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private next(): void {
		this.waiting.shift();
		this.render();
	}

	private render(): void {
		const { contentEl, plugin } = this;
		const [media] = this.waiting;
		contentEl.empty();
		if (!media) return void contentEl.createEl('p', { text: t('rerateNothing') });
		contentEl.createEl('p', { cls: 'seen-and-noted-game-title', text: t('rerateQuestion') });
		renderDuelSide(contentEl.createDiv({ cls: 'seen-and-noted-duel is-alone' }), plugin, media, () => {
			this.close();
			plugin.navigator.openSheet({ kind: 'media', path: media.path });
		}, false);
		const input = contentEl.createDiv({ cls: 'seen-and-noted-rerate' });
		const actions = contentEl.createDiv();
		new Setting(actions).addButton(button => button.setButtonText(t('duelSkip')).onClick(() => this.next()));
		starInput(input, plugin, null, rating => { if (rating !== null) this.reveal(media, rating, input, actions); }, true);
	}

	private reveal(media: Media, rating: number, input: HTMLElement, actions: HTMLElement): void {
		const { plugin } = this;
		const before = media.rating ?? 0;
		input.empty();
		actions.empty();
		input.setAttribute('role', 'status');
		input.setText(before === rating ? t('rerateSame', { rating: ratingNumber(rating) }) : t('rerateChanged', { before: ratingNumber(before), after: ratingNumber(rating) }));
		const setting = buttonLine(actions);
		if (before === rating) setting.addButton(button => button.setButtonText(t('next')).setCta().onClick(() => this.next()));
		else {
			setting.addButton(button => button.setButtonText(t('rerateKeep', { rating: ratingText(before) })).onClick(() => this.next()))
				.addButton(button => button.setButtonText(t('rerateTake', { rating: ratingText(rating) })).setCta().onClick(() => {
					void plugin.run(() => plugin.titles.setRating(media, rating)).then(isDone => { if (isDone) this.next(); });
				}));
		}
	}
}
