import { formatDate, formatRating, t } from '../i18n';
import type { MediaType } from '../domain/media';
import type SeenAndNotedPlugin from '../../../main';
import type { TraktComment } from '../providers/trakt';

function renderComment(parent: HTMLElement, { user, text, isSpoiler, isReview, likes, rating, date, link }: TraktComment): void {
	const item = parent.createDiv({ cls: 'seen-and-noted-comment' });
	const head = item.createDiv({ cls: 'seen-and-noted-comment-head' });
	head.createEl('strong', { text: user });
	head.createSpan({ cls: 'seen-and-noted-muted', text: [rating === null ? '' : formatRating(rating / 2), isReview ? t('commentReview') : '', date ? formatDate(date) : '', likes > 0 ? `♥ ${likes}` : ''].filter(Boolean).join(' · ') });
	const show = () => {
		// Written by someone else: only text, never a page
		for (const part of text.split(/\r?\n\s*\r?\n/)) item.createEl('p', { text: part });
		item.createEl('a', { cls: 'seen-and-noted-comment-link', text: t('commentOpen'), href: link });
	};
	if (!isSpoiler) return show();
	const button = item.createEl('button', { cls: 'seen-and-noted-link', text: t('commentSpoiler'), attr: { type: 'button' } });
	button.addEventListener('click', () => { button.remove(); show(); });
}

// Nothing is asked before the click
export function renderComments(parent: HTMLElement, plugin: SeenAndNotedPlugin, type: MediaType, id: number): void {
	const list = parent.createDiv({ cls: 'seen-and-noted-comments' });
	const problem = parent.createDiv({ cls: 'seen-and-noted-problem', attr: { role: 'alert' } });
	const button = parent.createEl('button', { cls: 'seen-and-noted-link', text: t('commentsShow'), attr: { type: 'button' } });
	let page = 0, shown = 0;
	button.addEventListener('click', () => {
		button.disabled = true;
		problem.empty();
		void (async () => {
			try {
				const { comments, total } = await plugin.trakt.comments(type, id, page + 1);
				if (!parent.isConnected) return;
				page++;
				shown += comments.length;
				comments.forEach(comment => renderComment(list, comment));
				if (shown === 0) list.createDiv({ cls: 'seen-and-noted-muted', text: t('commentsNone') });
				if (comments.length === 0 || shown >= total) button.remove();
				else button.setText(t('commentsMore'));
			} catch (error) {
				problem.setText(plugin.describeError(error));
			} finally {
				button.disabled = false;
			}
		})();
	});
}
