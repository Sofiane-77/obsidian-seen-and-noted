import { ModuleModal } from '../../../core/modal';
import { Setting } from 'obsidian';
import { setFeature, type Feature } from '../domain/features';
import type { Media } from '../domain/media';
import { t } from '../i18n';
import type { ScreenModule } from '../module';
import { CARD_INFO, DEFAULT_SETTINGS, LIST_INFO, type CardInfo } from '../settings';
import { renderCard, renderRow } from './components';

const MARKS = ['cardStatus', 'cardProgress'] as const satisfies readonly Feature[];

// What is said of each title in the library, with an example that follows the choices
export class CardModal extends ModuleModal {
	constructor(private readonly plugin: ScreenModule) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClasses(['seen-and-noted-window', 'seen-and-noted-card-window']);
		this.setTitle(t('cardInfo'));
		this.render();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	// One already seen and one in progress: each has something the other does not
	private examples(): Media[] {
		const { plugin } = this;
		const all = plugin.library.all();
		const seen = all.find(({ rating, watched, directors, runtime }) => (rating !== null || !plugin.shows('ratings')) && watched.length > 0 && directors.length > 0 && runtime !== null) ?? all[0];
		const isStarted = ({ type, episodesSeen, episodesTotal }: Media) => type === 'Series' && episodesTotal !== null && episodesSeen > 0 && episodesSeen < episodesTotal;
		const waiting = all.find(media => media !== seen && isStarted(media)) ?? all.find(media => media !== seen && media.status === 'Watchlist');
		return [seen, waiting].filter((media): media is Media => media !== undefined);
	}

	private render(): void {
		const { contentEl, plugin } = this;
		const { settings } = plugin;
		const isList = plugin.shows('listLayout') && settings.libraryLayout === 'list';
		contentEl.empty();
		const columns = contentEl.createDiv({ cls: 'seen-and-noted-card-choice' });
		const choices = columns.createDiv();
		const example = columns.createDiv({ cls: 'seen-and-noted-card-example', attr: { inert: '' } });
		example.toggleClass('is-list', isList);
		const media = this.examples();
		const draw = () => {
			example.empty();
			example.style.setProperty('--seen-and-noted-poster-width', `${settings.posterWidth}px`);
			for (const one of media) {
				if (isList) renderRow(example, plugin, one);
				else renderCard(example, plugin, one);
			};
		};
		const save = () => {
			void plugin.saveSettings();
			draw();
		};
		if (plugin.shows('listLayout')) {
			new Setting(choices).setName(t('resumeLayout')).addDropdown(dropdown => dropdown.addOption('grid', t('cardLayout.grid')).addOption('list', t('cardLayout.list'))
				.setValue(settings.libraryLayout).onChange(value => {
					settings.libraryLayout = value === 'list' ? 'list' : 'grid';
					void plugin.saveSettings();
					this.render();
					this.contentEl.querySelector<HTMLElement>('select:not(.is-measuring)')?.focus({ preventScroll: true });
				}));
		}
		if (!isList) new Setting(choices).setName(t('posterWidth')).addSlider(slider => slider.setLimits(100, 260, 10).setValue(settings.posterWidth).onChange(value => { settings.posterWidth = value; save(); }));
		const add = (name: CardInfo, isOn: boolean, onChange: (isOn: boolean) => void) => {
			if (name === 'rating' && !plugin.shows('ratings')) return;
			new Setting(choices).setName(t(`card.${name}`)).addToggle(toggle => toggle.setValue(isOn).onChange(value => { onChange(value); save(); }));
		};
		if (isList) {
			for (const name of LIST_INFO) add(name, settings.listInfo.includes(name), value => { settings.listInfo = LIST_INFO.filter(other => other === name ? value : settings.listInfo.includes(other)); });
		} else {
			for (const name of CARD_INFO) add(name, settings.cardInfo.includes(name), value => { settings.cardInfo = CARD_INFO.filter(other => other === name ? value : settings.cardInfo.includes(other)); });
			for (const mark of MARKS) {
				new Setting(choices).setName(t(`feature.${mark}`)).addToggle(toggle => toggle.setValue(plugin.shows(mark)).onChange(value => {
					settings.hiddenFeatures = setFeature(settings.hiddenFeatures, mark, value);
					save();
				}));
			}
		}
		draw();
		new Setting(contentEl).addButton(button => button.setButtonText(t('usualChoices')).onClick(() => {
			if (isList) settings.listInfo = [...DEFAULT_SETTINGS.listInfo];
			else {
				settings.cardInfo = [...DEFAULT_SETTINGS.cardInfo];
				settings.posterWidth = DEFAULT_SETTINGS.posterWidth;
				settings.hiddenFeatures = MARKS.reduce<string[]>((hidden, mark) => setFeature(hidden, mark, true), settings.hiddenFeatures);
			}
			void plugin.saveSettings();
			this.render();
		}));
	}
}
