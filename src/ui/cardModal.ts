import { Modal, Setting } from 'obsidian';
import { t } from '../i18n';
import type SeenAndNotedPlugin from '../main';
import { CARD_INFO, DEFAULT_SETTINGS } from '../settings';
import { renderCard } from './components';

// What is written under the posters, with an example that follows the choices
export class CardModal extends Modal {
	constructor(private readonly plugin: SeenAndNotedPlugin) {
		super(plugin.app);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('cardInfo'));
		this.render();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private render(): void {
		const { contentEl, plugin } = this;
		const { settings } = plugin;
		contentEl.empty();
		const columns = contentEl.createDiv({ cls: 'seen-and-noted-card-choice' });
		const choices = columns.createDiv();
		const example = columns.createDiv({ cls: 'seen-and-noted-card-example', attr: { inert: '' } });
		const media = plugin.library.all().find(({ rating, watched, directors, runtime }) => (rating !== null || !plugin.shows('ratings')) && watched.length > 0 && directors.length > 0 && runtime !== null) ?? plugin.library.all()[0];
		const draw = () => {
			example.empty();
			if (media) renderCard(example, plugin, media);
		};
		for (const name of CARD_INFO) {
			if (name === 'rating' && !plugin.shows('ratings')) continue;
			new Setting(choices).setName(t(`card.${name}`)).addToggle(toggle => toggle.setValue(settings.cardInfo.includes(name)).onChange(value => {
				settings.cardInfo = CARD_INFO.filter(other => other === name ? value : settings.cardInfo.includes(other));
				void plugin.saveSettings();
				draw();
			}));
		}
		draw();
		new Setting(contentEl).addButton(button => button.setButtonText(t('usualChoices')).onClick(() => {
			settings.cardInfo = [...DEFAULT_SETTINGS.cardInfo];
			void plugin.saveSettings();
			this.render();
		}));
	}
}
