
import { ModuleModal } from '../../../core/modal';
import { outOf } from '../domain/rating';
import { t } from '../i18n';
import type { ScreenModule } from '../module';

export const REPOSITORY = 'https://github.com/Sofiane-77/obsidian-seen-and-noted';
const GUIDES = ['import', 'notes', 'settings', 'network'] as const;
const EXAMPLES = ['words', 'genre', 'without', 'year', 'runtime', 'rating', 'watched', 'toWatch', 'status', 'both'] as const;

const guideUrl = (name: string) => `${REPOSITORY}/blob/main/docs/${name}.md`;

// How to search, the guides and where to ask
export class HelpModal extends ModuleModal {
	constructor(private readonly plugin: ScreenModule) {
		super(plugin);
	}

	onOpen(): void {
		const { contentEl, plugin } = this;
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(t('help'));
		const heading = (text: string) => contentEl.createEl('h3', { cls: 'seen-and-noted-help-heading', text });
		const muted = (text: string) => contentEl.createEl('p', { cls: 'seen-and-noted-muted', text });
		const link = (parent: HTMLElement, text: string, href: string) => parent.createEl('a', { cls: 'seen-and-noted-help-link', text, href });

		heading(t('helpSearch'));
		muted(t('helpSearchIntro'));
		const list = contentEl.createDiv({ cls: 'seen-and-noted-help-examples' });
		const values = { rating: outOf() * 0.8, year: new Date().getFullYear() };
		for (const name of EXAMPLES) {
			if ((name === 'rating' || name === 'status') && !plugin.shows('ratings')) continue;
			const query = t(`helpExample.${name}.query`, values);
			const button = list.createEl('button', { cls: 'seen-and-noted-help-example', attr: { type: 'button' } });
			button.createEl('code', { text: query });
			button.createSpan({ cls: 'seen-and-noted-muted', text: t(`helpExample.${name}`, values) });
			button.addEventListener('click', () => {
				this.close();
				void plugin.navigator.searchLibrary(query);
			});
		}
		link(contentEl, t('helpMore'), guideUrl('search'));

		heading(t('helpGuides'));
		muted(t('helpGuidesIntro'));
		const guides = contentEl.createDiv({ cls: 'seen-and-noted-help-links' });
		for (const name of GUIDES) link(guides, t(`helpGuide.${name}`), guideUrl(name));

		heading(t('helpProblem'));
		link(contentEl, t('helpReport'), `${REPOSITORY}/issues`);
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
