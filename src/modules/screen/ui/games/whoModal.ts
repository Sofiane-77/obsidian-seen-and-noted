import { Setting } from 'obsidian';
import { answersTo, questionsAbout, shuffle, type Asked, type Clue } from '../../domain/games';
import type { Media } from '../../domain/media';
import { formatDuration, formatRating, t } from '../../i18n';
import { buttonLine, renderPoster, section } from '../components';
import { renderDuelSide } from '../duelModal';
import { GameModal } from './gameModal';

function valueText(clue: Clue, value: string): string {
	if (clue === 'longer') return formatDuration(Number(value));
	return clue === 'myRating' ? formatRating(Number(value)) : value;
}

// Questions shown at first: a cast has a hundred names
const SHOWN = 8;

// The game thinks of a title, and answers yes or no
export class WhoModal extends GameModal {
	protected readonly game = 'who';
	protected readonly sizes = [12, 18, 24, 36];
	protected readonly usualSize = 18;
	protected readonly hasAll = false;
	protected readonly minimum = 6;
	protected readonly hasLibrary = true;
	private titles: Media[] = [];
	private out = new Set<string>();
	private secret: Media | null = null;
	private log: { question: string; isYes: boolean; removed: number }[] = [];
	private clue: Clue | null = null;

	protected begin(titles: Media[]): void {
		this.titles = titles;
		this.out = new Set();
		this.secret = shuffle(titles)[0] ?? null;
		this.log = [];
		this.clue = null;
		this.render();
	}

	private render(): void {
		const { contentEl, plugin, secret } = this;
		if (!secret) return;
		contentEl.empty();
		const left = this.titles.filter(({ path }) => !this.out.has(path));
		const isLast = left.length === 1;
		const last = this.log[this.log.length - 1];
		const status = contentEl.createDiv({ cls: 'seen-and-noted-who-status', attr: { role: 'status' } });
		status.createEl('p', { cls: 'seen-and-noted-game-title', text: last ? `${last.question} ${t(last.isYes ? 'whoYes' : 'whoNo')}` : t('whoStart', { count: left.length }) });
		status.createEl('p', { text: isLast ? t('whoLast') : last ? t('whoLeft', { removed: last.removed, count: left.length }) : t('whoHelp') });
		if (!isLast) this.renderQuestions(left, secret);
		const possible = section(contentEl, t('whoPossible', { count: left.length, total: this.titles.length }));
		if (!isLast) possible.createEl('p', { cls: 'seen-and-noted-muted', text: t('whoTouch') });
		const grid = possible.createDiv({ cls: 'seen-and-noted-tiles is-small seen-and-noted-who-tiles' });
		for (const media of this.titles) {
			const isOut = this.out.has(media.path);
			const tile = grid.createEl('button', { cls: 'seen-and-noted-tile', attr: { type: 'button' } });
			renderPoster(tile, plugin.posters.source(media, 'w185'), media.title);
			tile.createDiv({ cls: 'seen-and-noted-card-title', text: media.title, attr: { title: media.title } });
			tile.disabled = isOut;
			tile.toggleClass('is-last', isLast && !isOut);
			tile.addEventListener('click', () => this.propose(media, secret));
		}
		if (this.log.length > 1) {
			const history = contentEl.createEl('details', { cls: 'seen-and-noted-who-log' });
			history.createEl('summary', { text: t('whoLog', { count: this.log.length }) });
			const list = history.createEl('ol');
			for (const { question, isYes } of this.log) list.createEl('li', { text: `${question} ${t(isYes ? 'whoYes' : 'whoNo')}` });
		}
		new Setting(contentEl).addButton(button => button.setButtonText(t('whoGiveUp')).onClick(() => this.showSecret(secret, t('whoSecret'))));
		// The answer is at the top
		this.modalEl.scrollTop = contentEl.scrollTop = 0;
	}

	// A subject, then its questions in full: one click asks
	private renderQuestions(left: Media[], secret: Media): void {
		const questions = questionsAbout(left);
		const [first] = questions.keys();
		// Twins: only the posters can answer
		if (!first) return;
		const parent = section(this.contentEl, t('whoAbout'));
		const subjects = parent.createDiv({ cls: 'seen-and-noted-chips', attr: { role: 'group', 'aria-label': t('whoAbout') } });
		const list = parent.createDiv({ cls: 'seen-and-noted-who-questions' });
		const show = (clue: Clue, limit = SHOWN) => {
			this.clue = clue;
			chips.forEach((chip, name) => { chip.toggleClass('is-active', name === clue); chip.setAttribute('aria-pressed', String(name === clue)); });
			list.empty();
			const values = questions.get(clue) ?? [];
			for (const value of values.slice(0, limit)) {
				const question = t(`ask.${clue}`, { value: valueText(clue, value) });
				list.createEl('button', { text: question, attr: { type: 'button' } }).addEventListener('click', () => this.ask({ clue, value }, question, left, secret));
			}
			if (values.length > limit) {
				list.createEl('button', { cls: 'seen-and-noted-who-more', text: t('whoMore', { count: values.length - limit }), attr: { type: 'button' } }).addEventListener('click', () => {
					show(clue, Infinity);
					list.querySelectorAll('button')[limit]?.focus();
				});
			}
		};
		const chips = new Map(Array.from(questions.keys(), clue => [clue, subjects.createEl('button', { text: t(`clue.${clue}`), attr: { type: 'button' } })]));
		chips.forEach((chip, clue) => chip.addEventListener('click', () => show(clue)));
		show(this.clue && questions.has(this.clue) ? this.clue : first);
	}

	private ask(asked: Asked, question: string, left: Media[], secret: Media): void {
		const isYes = answersTo(secret, asked);
		const removed = left.filter(media => answersTo(media, asked) !== isYes);
		removed.forEach(({ path }) => this.out.add(path));
		this.log.push({ question, isYes, removed: removed.length });
		this.render();
		this.contentEl.querySelector<HTMLElement>('.seen-and-noted-chips .is-active, .seen-and-noted-tile.is-last')?.focus({ preventScroll: true });
	}

	// A wrong title costs a question
	private propose(media: Media, secret: Media): void {
		const isFound = media === secret;
		this.log.push({ question: t('ask.title', { title: media.title }), isYes: isFound, removed: isFound ? 0 : 1 });
		if (isFound) return this.showSecret(secret, t('whoFound', { count: this.log.length }));
		this.out.add(media.path);
		this.render();
	}

	private showSecret(secret: Media, title: string): void {
		const { contentEl, plugin } = this;
		contentEl.empty();
		contentEl.createEl('p', { cls: 'seen-and-noted-game-title', text: title, attr: { role: 'status' } });
		renderDuelSide(contentEl.createDiv({ cls: 'seen-and-noted-duel is-alone' }), plugin, secret, () => this.openSheet(secret));
		buttonLine(contentEl)
			.addButton(button => button.setButtonText(t('openSheet')).onClick(() => this.openSheet(secret)))
			.addButton(button => button.setButtonText(t('playAgain')).setCta().onClick(() => this.playAgain()));
	}
}
