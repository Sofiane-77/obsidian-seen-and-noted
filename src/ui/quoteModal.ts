import { Modal } from 'obsidian';
import { readQuotes, type Media } from '../domain/media';
import { normalize } from '../domain/search';
import type { FoundQuote, QuoteLanguage } from '../domain/wikiquote';
import { t } from '../i18n';
import type SeenAndNotedPlugin from '../main';
import { pageUrl, type QuotePage } from '../wikiquote';
import { iconButton, section } from './components';

// The quotes of Wikiquote for a title. Only the chosen ones go in the note.
export class QuoteModal extends Modal {
	private isClosed = false;
	private isLoading = true;
	private failure = '';
	private query = '';
	private pages: QuotePage[] = [];
	// The season on screen, by language, and the pages already asked
	private readonly seasons = new Map<QuoteLanguage, QuotePage>();
	private readonly chosen: Set<string>;
	private list!: HTMLElement;

	constructor(private readonly plugin: SeenAndNotedPlugin, private readonly media: Media) {
		super(plugin.app);
		this.chosen = new Set(media.quotes);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(t('findQuotes'));
		this.contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('findQuotesFor', { title: this.media.title }) });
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
		try {
			const found = await plugin.wikiquote.find(media.type, media.tmdbId ?? 0);
			const only = plugin.settings.quoteLanguage;
			const languages: QuoteLanguage[] = only ? [only] : plugin.language().toLowerCase().startsWith('fr') ? ['fr', 'en'] : ['en', 'fr'];
			for (const language of languages) {
				const page = found[language];
				if (!page || this.isClosed) continue;
				this.pages.push(await plugin.wikiquote.page(language, page));
				this.render();
			}
		} catch (error) {
			this.failure = plugin.describeError(error);
		}
		this.isLoading = false;
		this.render();
	}

	private render(): void {
		if (this.isClosed) return;
		this.list.empty();
		const pages = this.pages.filter(({ quotes, seasons }) => quotes.length > 0 || seasons.length > 0);
		for (const page of pages) this.renderPage(page);
		if (this.isLoading) this.list.createDiv({ cls: 'seen-and-noted-muted', text: t('findingQuotes') });
		else if (this.failure) this.list.createDiv({ cls: 'seen-and-noted-muted', text: this.failure });
		else if (pages.length === 0) this.list.createDiv({ cls: 'seen-and-noted-empty', text: t('noQuoteFound') });
	}

	private renderPage(page: QuotePage): void {
		const season = this.seasons.get(page.language);
		const quotes = [...page.quotes, ...season?.quotes ?? []];
		const matching = quotes.filter(quote => !this.query || normalize(`${quote.lines.map(({ speaker }) => speaker).join(' ')} ${quote.text}`).includes(this.query));
		const parent = section(this.list, t(`quotes.${page.language}`), quotes.length > 0 ? String(matching.length) : '');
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
		const isDone = await this.plugin.run(() => this.plugin.edit(this.media, t(isAdded ? 'change.quoteAdded' : 'change.quoteRemoved'), current => {
			const others = readQuotes(current).filter(quote => quote !== text);
			return { quotes: isAdded ? [...others, text] : others };
		}));
		if (!isDone) return;
		if (isAdded) this.chosen.add(text);
		else this.chosen.delete(text);
	}
}
