import { toList } from '../domain/frontmatter';
import { isGoodPart, writtenIn } from '../domain/genres';
import type { Media } from '../domain/media';
import { t } from '../i18n';
import type { ScreenModule } from '../module';

// A line above the library when a good part of it is in the other language: who does not know the update would never
// find it. Only between English and French, the two languages the genres can tell. Shown until the user answers.
export class LanguageOffer {
	private drawn = '';
	// A note that did not change keeps the same object
	private readonly known = new WeakMap<Media, 'en' | 'fr' | null>();

	constructor(private readonly plugin: ScreenModule, readonly element: HTMLElement) {}

	refresh(): void {
		const { plugin, element } = this;
		const language = plugin.language().slice(0, 2);
		const count = this.count(language);
		const state = count ? `${language} ${count}` : '';
		if (state === this.drawn) return;
		this.drawn = state;
		element.empty();
		if (!count) return;
		const line = element.createDiv({ cls: 'seen-and-noted-offer' });
		line.createSpan({ text: t(language === 'fr' ? 'languageOfferFrench' : 'languageOfferEnglish', { count }) });
		// The whole library is updated, not only these: a saga would have two names
		line.createEl('button', { cls: 'seen-and-noted-link', text: t('languageOfferUpdate'), attr: { type: 'button' } }).addEventListener('click', () => {
			void plugin.answerLanguage();
			plugin.navigator.openRefresh();
		});
		line.createEl('button', { cls: 'seen-and-noted-link', text: t('offerRefuse'), attr: { type: 'button' } }).addEventListener('click', () => void plugin.answerLanguage());
	}

	// 0: nothing to ask
	private count(language: string): number {
		const { settings, library } = this.plugin;
		if (!settings.apiKey || settings.answeredLanguage === language || (language !== 'fr' && language !== 'en')) return 0;
		// Genres the user keeps as they are say nothing of the rest
		if (settings.refreshSkipped.includes('Genre')) return 0;
		const titles = library.all().filter(({ tmdbId }) => tmdbId !== null);
		const others = titles.filter(media => {
			const found = this.languageOf(media);
			return found !== null && found !== language;
		}).length;
		return isGoodPart(others, titles.length) ? others : 0;
	}

	// As the note has them: the library already shows its genres in the language of the user
	private languageOf(media: Media): 'en' | 'fr' | null {
		const known = this.known.get(media);
		if (known !== undefined) return known;
		const found = writtenIn(toList(this.plugin.library.notes.frontmatter(media)['Genre']));
		this.known.set(media, found);
		return found;
	}
}
