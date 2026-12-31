import { ModuleModal } from '../../../core/modal';
import { Platform } from 'obsidian';
import { youtubeId } from '../domain/trailer';
import { t } from '../i18n';
import type { ScreenModule } from '../module';

// In a window or in the browser, as the user chose. Only YouTube can be read in a window.
export function openTrailer(plugin: ScreenModule, title: string, address: string): void {
	const id = plugin.settings.trailerWindow ? youtubeId(address) : null;
	if (id) new TrailerModal(plugin, title, address, id).open();
	else window.open(address);
}

class TrailerModal extends ModuleModal {
	constructor(plugin: ScreenModule, private readonly title: string, private readonly address: string, private readonly id: string) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal', 'seen-and-noted-trailer');
		this.setTitle(this.title);
		this.contentEl.createEl('iframe', { attr: {
			// This address leaves no cookie before the video plays
			src: `https://www.youtube-nocookie.com/embed/${this.id}?autoplay=1&rel=0${Platform.isMobile ? '&playsinline=1' : ''}`,
			title: `${t('trailer')} ${this.title}`, allow: 'autoplay; encrypted-media; fullscreen; picture-in-picture', allowfullscreen: 'true', referrerpolicy: 'strict-origin-when-cross-origin',
		} });
		const line = this.contentEl.createDiv({ cls: 'seen-and-noted-next' });
		// Some studios only allow their videos on YouTube
		line.createSpan({ cls: 'seen-and-noted-muted', text: t('trailerRefused') });
		line.createEl('button', { text: t('trailerBrowser'), attr: { type: 'button' } }).addEventListener('click', () => {
			this.close();
			window.open(this.address);
		});
	}

	// The sound stops with the window
	onClose(): void {
		this.contentEl.empty();
	}
}
