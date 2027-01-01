import { ModuleFuzzyModal } from '../../../core/modal';
import { type Editor } from 'obsidian';
import type { Media } from '../domain/media';
import { formatQuote, placeQuote } from '../domain/quote';
import { t } from '../i18n';
import type { ScreenModule } from '../module';

interface Item { media: Media; quote: string }

// The quotes kept on the sheets go where the user is writing. The titles named in this note come first.
export class InsertQuoteModal extends ModuleFuzzyModal<Item> {
	constructor(private readonly plugin: ScreenModule, private readonly editor: Editor, private readonly sourcePath: string) {
		super(plugin);
		this.setPlaceholder(t('insertQuotePick'));
		this.emptyStateText = t('insertQuoteNone');
	}

	getItems(): Item[] {
		const links = this.plugin.app.metadataCache.resolvedLinks[this.sourcePath] ?? {};
		const rank = ({ path }: Media) => path === this.sourcePath || path in links ? 0 : 1;
		return this.plugin.library.all().filter(({ quotes }) => quotes.length > 0)
			.sort((a, b) => rank(a) - rank(b) || a.title.localeCompare(b.title))
			.flatMap(media => media.quotes.map(quote => ({ media, quote })));
	}

	getItemText({ media, quote }: Item): string {
		return `${quote} — ${media.title}`;
	}

	onChooseItem({ media, quote }: Item): void {
		const { plugin, editor, sourcePath } = this;
		const { quoteStyle } = plugin.settings;
		const file = plugin.library.notes.file(media);
		const name = media.title.replace(/[[\]|]/g, '');
		const link = file && file.path !== sourcePath ? plugin.app.fileManager.generateMarkdownLink(file, sourcePath, '', name) : media.title;
		const text = formatQuote(quote, media.year ? `${link}, ${media.year}` : link, quoteStyle, [t('quoteOpen'), t('quoteClose')]);
		const from = editor.getCursor('from');
		const to = editor.getCursor('to');
		editor.replaceSelection(placeQuote(text, quoteStyle, editor.getLine(from.line).slice(0, from.ch), editor.getLine(to.line).slice(to.ch)));
	}
}
