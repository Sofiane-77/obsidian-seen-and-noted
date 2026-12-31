import { ModuleModal } from '../../../core/modal';
import { Setting } from 'obsidian';
import { platformNames } from '../domain/names';
import { normalize } from '../domain/search';
import { t } from '../i18n';
import type { ScreenModule } from '../module';
import { countrySelect } from './components';
import { addJustWatch } from './credits';

// The best known ones of the country. The search finds the others.
const SHOWN = 24;
// Films to rent or buy one by one: "What to watch" only knows what a subscription includes
const SHOPS = / (?:Store|VOD)$/i;

// The streaming platforms of the user, from the ones that exist in their country
export class PlatformsModal extends ModuleModal {
	private names: string[] = [];
	private query = '';
	private request = 0;
	private chips!: HTMLElement;
	private status!: HTMLElement;

	constructor(private readonly plugin: ScreenModule, private readonly onDone: () => void) {
		super(plugin);
	}

	onOpen(): void {
		const { contentEl, plugin } = this;
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('myPlatforms'));
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('platformsHelp') });
		new Setting(contentEl).setName(t('country')).then(({ controlEl }) => {
			countrySelect(controlEl, plugin).addEventListener('change', () => void this.load());
		});
		const search = contentEl.createEl('input', { type: 'search', cls: 'seen-and-noted-add-search', placeholder: t('platformsSearch'), attr: { 'aria-label': t('platformsSearch') } });
		search.addEventListener('input', () => { this.query = normalize(search.value.trim()); this.draw(); });
		this.chips = contentEl.createDiv({ cls: 'seen-and-noted-chips seen-and-noted-platforms' });
		this.status = contentEl.createEl('p', { cls: 'seen-and-noted-muted', attr: { role: 'status' } });
		addJustWatch(contentEl.createEl('p'));
		new Setting(contentEl).addButton(button => button.setButtonText(t('ok')).setCta().onClick(() => this.close()));
		void this.load();
	}

	onClose(): void {
		this.request++;
		this.contentEl.empty();
		this.onDone();
	}

	private async load(): Promise<void> {
		const { plugin } = this;
		const request = ++this.request;
		this.names = [];
		this.draw(t('loading'));
		let problem = '';
		try {
			const names = await plugin.tmdb.countryPlatforms(plugin.settings.country);
			if (request !== this.request) return;
			this.names = platformNames(names, plugin.settings).filter(name => !SHOPS.test(name));
		} catch (error) {
			if (request !== this.request) return;
			problem = plugin.describeError(error);
		}
		this.draw(problem);
	}

	// Theirs first, even without a connection
	private draw(message = ''): void {
		const { plugin, chips, query } = this;
		const mine = plugin.myPlatforms();
		const matching = Array.from(new Set([...mine, ...this.names])).filter(name => normalize(name).includes(query));
		const shown = matching.slice(0, Math.max(SHOWN, mine.length));
		chips.empty();
		for (const name of shown) {
			const isOn = mine.includes(name);
			const chip = chips.createEl('button', { cls: isOn ? 'is-active' : '', text: name, attr: { type: 'button', 'aria-pressed': String(isOn) } });
			// The place of a chip does not change under the finger
			chip.addEventListener('click', () => {
				const isNowOn = plugin.togglePlatform(name);
				chip.toggleClass('is-active', isNowOn);
				chip.setAttribute('aria-pressed', String(isNowOn));
			});
		}
		const left = matching.length - shown.length;
		this.status.setText(message || (matching.length === 0 ? t('platformsNothing') : left > 0 ? t('platformsMore', { count: left }) : ''));
	}
}
