
import { ModuleModal } from '../../../core/modal';
import { readQuotes, type Media } from '../domain/media';
import { normalize } from '../domain/search';
import { isQuoteLanguage, QUOTE_LANGUAGES, type FoundQuote, type QuoteLanguage } from '../domain/wikiquote';
import { languageLabel, ownLanguageName, t } from '../i18n';
import type { ScreenModule } from '../module';
import { pageUrl, type QuotePage, type QuotePages } from '../providers/wikiquote';
import { iconButton, section } from './components';

const byName = <T extends string>(codes: readonly T[]) => codes.map(code => ({ code, name: ownLanguageName(code) })).sort((a, b) => a.name.localeCompare(b.name));
const hasQuotes = ({ quotes, seasons }: QuotePage) => quotes.length > 0 || seasons.length > 0;

// The quotes of Wikiquote for a title. Only the chosen ones go in the note.
export class QuoteModal extends ModuleModal {
	private isClosed = false;
	private isLoading = true;
	private failure = '';
	private again: () => Promise<void> = () => this.load();
	private query = '';
	// Where Wikiquote has a page, the language on screen and what was already read
	private found: QuotePages = {};
	private language: QuoteLanguage | undefined;
	private readonly pages = new Map<QuoteLanguage, QuotePage>();
	// The language the user expected, when it has nothing
	private missing = '';
	// The season on screen, by language, and the pages already asked
	private readonly seasons = new Map<QuoteLanguage, QuotePage>();
	private readonly chosen: Set<string>;
	private bar!: HTMLElement;
	private select: HTMLSelectElement | undefined;
	private list!: HTMLElement;

	constructor(private readonly plugin: ScreenModule, private readonly media: Media) {
		super(plugin);
		this.chosen = new Set(media.quotes);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(t('findQuotes'));
		this.contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('findQuotesFor', { title: this.media.title }) });
		this.bar = this.contentEl.createDiv();
		const input = this.contentEl.createEl('input', { type: 'search', cls: 'seen-and-noted-add-search', placeholder: t('filterQuotes'), attr: { 'aria-label': t('filterQuotes') } });
		input.addEventListener('input', () => {
			this.query = normalize(input.value.trim());
			this.render();
		});
		this.list = this.contentEl.createDiv({ attr: { 'aria-live': 'polite' } });
		this.render();
		void this.load();
	}

	onClose(): void {
		this.isClosed = true;
		this.contentEl.empty();
	}

	// One request at a time: Wikiquote quickly refuses more
	private async load(): Promise<void> {
		const { plugin, media } = this;
		await this.attempt(async () => {
			this.found = await plugin.wikiquote.find(media.type, media.tmdbId ?? 0);
			const wanted = plugin.settings.quoteLanguage || (plugin.language().split('-')[0] ?? '').toLowerCase();
			const readable = QUOTE_LANGUAGES.filter(language => this.found[language]);
			this.renderLanguages(readable);
			// The wanted language first, then the next one that has something
			for (const language of [...readable.filter(code => code === wanted), ...readable.filter(code => code !== wanted)]) {
				if (this.isClosed) return;
				this.language = language;
				if (hasQuotes(await this.read(language))) break;
			}
			// A page in that language that is only linked below is not missing
			if (this.language !== wanted && (isQuoteLanguage(wanted) || !this.found[wanted])) this.missing = wanted;
		});
	}

	private async read(language: QuoteLanguage): Promise<QuotePage> {
		const page = this.pages.get(language) ?? await this.plugin.wikiquote.page(language, this.found[language] ?? '');
		// A film has no season: a link to one leads to another title
		const own = this.media.type === 'Movie' ? { ...page, seasons: [] } : page;
		this.pages.set(language, own);
		return own;
	}

	private async attempt(work: () => Promise<void>): Promise<void> {
		this.isLoading = true;
		this.failure = '';
		this.render();
		try {
			await work();
		} catch (error) {
			this.failure = this.plugin.describeError(error);
			this.again = () => this.attempt(work);
		}
		this.isLoading = false;
		this.render();
	}

	private renderLanguages(readable: readonly QuoteLanguage[]): void {
		if (this.isClosed) return;
		this.bar.empty();
		if (readable.length < 2) return;
		const label = this.bar.createEl('label', { cls: 'seen-and-noted-quote-language' });
		label.createSpan({ text: t('quoteLanguageShown') });
		const select = label.createEl('select', { cls: 'dropdown' });
		for (const { code, name } of byName(readable)) select.createEl('option', { value: code, text: name, attr: { lang: code } });
		select.addEventListener('change', () => {
			const language = select.value;
			if (!isQuoteLanguage(language)) return;
			this.language = language;
			this.missing = '';
			void this.attempt(async () => { await this.read(language); }).then(() => select.focus());
		});
		this.select = select;
	}

	private render(): void {
		if (this.isClosed) return;
		if (this.select) {
			this.select.value = this.language ?? '';
			this.select.disabled = this.isLoading;
		}
		this.list.empty();
		const page = this.language && this.pages.get(this.language);
		if (this.isLoading) this.list.createDiv({ cls: 'seen-and-noted-muted', text: t('findingQuotes') });
		else if (this.failure) {
			this.list.createEl('p', { cls: 'seen-and-noted-muted', text: this.failure });
			this.list.createEl('button', { text: t('tryAgain'), attr: { type: 'button' } }).addEventListener('click', () => void this.again());
		} else if (page && hasQuotes(page)) {
			if (this.missing) this.list.createDiv({ cls: 'seen-and-noted-muted', text: t('noQuoteIn', { language: languageLabel(this.missing) }) });
			this.renderPage(page);
		} else {
			const hasOthers = Object.keys(this.found).some(code => !isQuoteLanguage(code));
			this.list.createDiv({ cls: 'seen-and-noted-empty', text: page && !this.missing ? t('noQuoteIn', { language: languageLabel(page.language) }) : t(hasOthers ? 'noQuoteHere' : 'noQuoteFound') });
		}
		if (!this.isLoading) this.renderOthers(!page);
	}

	// Pages this plugin does not read well enough: a link, rather than a wrong quote
	private renderOthers(isOpen: boolean): void {
		const others = byName(Object.keys(this.found).filter(code => !isQuoteLanguage(code)));
		if (others.length === 0) return;
		const details = this.list.createEl('details', { cls: 'seen-and-noted-quote-others', attr: isOpen ? { open: '' } : {} });
		details.createEl('summary', { text: t('quotesElsewhere', { count: others.length }) });
		const links = details.createDiv({ cls: 'seen-and-noted-facts seen-and-noted-quote-links' });
		for (const { name, code } of others) links.createEl('a', { text: name, href: pageUrl(code, this.found[code] ?? ''), attr: { lang: code } });
	}

	private renderPage(page: QuotePage): void {
		const season = this.seasons.get(page.language);
		const quotes = [...page.quotes, ...season?.quotes ?? []];
		const matching = quotes.filter(quote => !this.query || normalize(`${quote.lines.map(({ speaker }) => speaker).join(' ')} ${quote.text}`).includes(this.query));
		const parent = section(this.list, t('quotesIn', { language: languageLabel(page.language) }), quotes.length > 0 ? String(matching.length) : '');
		if (page.seasons.length > 0) this.renderSeasons(parent, page, season);
		for (const quote of matching) this.renderQuote(parent, quote);
		if (matching.length === 0 && (quotes.length > 0 || season)) parent.createDiv({ cls: 'seen-and-noted-muted', text: t('noQuoteMatch') });
		const source = parent.createDiv({ cls: 'seen-and-noted-facts seen-and-noted-quote-source' });
		source.createEl('a', { text: t('quoteSource'), href: (season ?? page).url });
		source.createSpan({ text: ' · CC BY-SA 4.0' });
	}

	private renderSeasons(parent: HTMLElement, page: QuotePage, shown: QuotePage | undefined): void {
		const select = parent.createEl('select', { cls: 'dropdown seen-and-noted-quote-season', attr: { 'aria-label': t('pickSeason'), 'data-language': page.language } });
		select.createEl('option', { value: '', text: t('pickSeason') });
		for (const { page: name, label } of page.seasons) select.createEl('option', { value: name, text: /^\d+$/.test(label) ? t('season', { number: label }) : label });
		select.value = page.seasons.find(({ page: name }) => shown && pageUrl(page.language, name) === shown.url)?.page ?? '';
		select.addEventListener('change', () => {
			const name = select.value;
			select.disabled = true;
			void this.plugin.run(async () => {
				if (name) this.seasons.set(page.language, await this.plugin.wikiquote.page(page.language, name, true));
				else this.seasons.delete(page.language);
			}).then(() => {
				this.render();
				this.list.querySelector<HTMLElement>(`[data-language="${page.language}"]`)?.focus();
			});
		});
	}

	private renderQuote(parent: HTMLElement, { lines, text }: FoundQuote): void {
		const row = parent.createDiv({ cls: 'seen-and-noted-viewing seen-and-noted-found-quote' });
		const quote = row.createEl('blockquote', { cls: 'seen-and-noted-quote-text' });
		for (const line of lines) {
			const element = quote.createDiv();
			if (line.speaker) element.createSpan({ cls: 'seen-and-noted-quote-speaker', text: line.speaker });
			element.createSpan({ text: line.text });
		}
		const isChosen = this.chosen.has(text);
		const button = iconButton(row, isChosen ? 'check' : 'plus', t(isChosen ? 'removeQuote' : 'addQuote'), () => {
			button.disabled = true;
			void this.toggle(text).then(() => {
				const next = this.renderQuoteAgain(parent, row, { lines, text });
				next?.focus();
			});
		});
		button.toggleClass('is-active', isChosen);
	}

	// In place: the list keeps its scroll position
	private renderQuoteAgain(parent: HTMLElement, row: HTMLElement, quote: FoundQuote): HTMLElement | null {
		if (!row.isConnected) return null;
		this.renderQuote(parent, quote);
		const added = parent.lastElementChild;
		if (added) row.replaceWith(added);
		return added?.querySelector('button') ?? null;
	}

	private async toggle(text: string): Promise<void> {
		const isAdded = !this.chosen.has(text);
		const isDone = await this.plugin.run(() => this.plugin.titles.edit(this.media, t(isAdded ? 'change.quoteAdded' : 'change.quoteRemoved'), current => {
			const others = readQuotes(current).filter(quote => quote !== text);
			return { quotes: isAdded ? [...others, text] : others };
		}));
		if (!isDone) return;
		if (isAdded) this.chosen.add(text);
		else this.chosen.delete(text);
	}
}
