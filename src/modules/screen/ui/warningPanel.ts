import { ModuleFuzzyModal, ModuleModal } from '../../../core/modal';
import { type ButtonComponent, Notice, setIcon, Setting } from 'obsidian';
import { type SubjectVotes, type ToldEpisode, type Topic, type Verdict } from '../domain/dogDie';
import { itemNumber } from '../domain/dogDie';
import { toLocalDate } from '../domain/dates';
import type { Media } from '../domain/media';
import { DOG_DIE, dogDieKey, type TitleVotes, type WantedTitle } from '../providers/dogDie';
import { formatDate, t, warningLabel } from '../i18n';
import type { ScreenModule } from '../module';
import { buttonLine } from './components';
import { addDogDie } from './credits';
import { WarningsModal } from './warningModals';

const TITLES = { yes: 'dogDie.yes', mixed: 'dogDie.mixed', no: 'dogDie.no' } as const satisfies Partial<Record<Verdict, string>>;

type Answer = { kind: 'none' } | { kind: 'loading' } | { kind: 'votes'; votes: TitleVotes | null } | { kind: 'error'; message: string };

// The warnings of a title: the ones of the user, then the votes of DoesTheDogDie with a key. Their names are one click away.
export class WarningPanel {
	private isOpen: boolean;
	private answer: Answer = { kind: 'none' };
	// By subject: where it happens, or why it could not be read
	private readonly places = new Map<string, ToldEpisode[] | 'loading' | { message: string }>();

	constructor(private readonly plugin: ScreenModule, private readonly parent: HTMLElement, private readonly title: WantedTitle, private media: Media | null) {
		this.isOpen = plugin.settings.warningsOpen;
		if (!plugin.settings.warnings) return;
		parent.addClass('seen-and-noted-warnings');
		if (plugin.warningVotes.showsDogDie()) void this.ask();
		else this.render();
	}

	update(media: Media): void {
		this.media = media;
		if (this.plugin.settings.warnings) this.render();
	}

	private async ask(isAgain = false): Promise<void> {
		// Only the notes are read: a title without votes there is not a problem to tell
		if (!this.plugin.warningVotes.usesDogDie() && !this.plugin.warningVotes.knownVotes(this.title, this.media)) {
			this.answer = { kind: 'none' };
			return this.render();
		}
		this.answer = { kind: 'loading' };
		this.places.clear();
		this.render();
		try {
			this.answer = { kind: 'votes', votes: await this.plugin.warningVotes.readVotes(this.title, this.media, isAgain) };
		} catch (error) {
			const message = this.plugin.describeError(error);
			// What was read before is still there
			const known = this.plugin.warningVotes.knownVotes(this.title, this.media);
			if (known) new Notice(message);
			this.answer = known ? { kind: 'votes', votes: known } : { kind: 'error', message };
		}
		this.render();
	}

	private link(parent: HTMLElement, text: string, onClick: () => void, name: string): HTMLButtonElement {
		const button = parent.createEl('button', { cls: 'seen-and-noted-link', text, attr: { type: 'button' } });
		button.dataset['name'] = name;
		button.addEventListener('click', onClick);
		return button;
	}

	private render(): void {
		const { parent, plugin, answer, media } = this;
		const focused = parent.contains(parent.doc.activeElement) ? (parent.doc.activeElement as HTMLElement).dataset['name'] ?? '' : null;
		parent.empty();
		const own = media?.warnings ?? [];
		const votes = answer.kind === 'votes' ? answer.votes : null;
		const subjects = votes ? plugin.warningVotes.subjectsOf(votes) : [];
		const told = subjects.filter(({ verdict, subject }) => verdict === 'yes' && !own.includes(subject)).length + own.length;
		const mixed = subjects.filter(({ verdict, subject }) => verdict === 'mixed' && !own.includes(subject)).length;

		if (told > 0 || votes) {
			const button = parent.createEl('button', { cls: 'seen-and-noted-warnings-button', attr: { type: 'button' } });
			button.dataset['name'] = 'open';
			setIcon(button.createSpan(), told + mixed > 0 ? 'triangle-alert' : 'message-circle-question');
			button.createSpan({ text: [told > 0 && t('warningsCount', { count: told }), mixed > 0 && t('dogDieMixedCount', { count: mixed })].filter(Boolean).join(' · ') || t('dogDieSeeVotes') });
			setIcon(button.createSpan({ cls: 'seen-and-noted-warnings-arrow' }), 'chevron-down');
			const list = parent.createDiv({ cls: 'seen-and-noted-warnings-list' });
			this.renderList(list, own, subjects, votes);
			const update = () => {
				list.toggle(this.isOpen);
				// The poster stays next to the title
				parent.closest('.seen-and-noted-header')?.toggleClass('has-open-warnings', this.isOpen);
				button.setAttribute('aria-expanded', String(this.isOpen));
			};
			button.addEventListener('click', () => {
				this.isOpen = !this.isOpen;
				update();
			});
			update();
		} else if (media && answer.kind !== 'loading') this.link(parent, t('warningAdd'), () => this.edit(), 'edit');
		// Their terms ask for it wherever something of theirs is shown
		if (votes) addDogDie(parent);
		this.renderState();
		if (focused !== null) (parent.querySelector<HTMLElement>(`[data-name="${focused}"]`) ?? parent.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true });
	}

	// Nothing found is said: silence would look like "nothing in it"
	private renderState(): void {
		const { parent, answer } = this;
		if (answer.kind === 'none' || (answer.kind === 'votes' && answer.votes)) return;
		const line = parent.createDiv({ cls: 'seen-and-noted-warnings-state', attr: { role: 'status' } });
		if (answer.kind === 'loading') return line.setText(t('dogDieLoading'));
		line.appendText(`${answer.kind === 'error' ? answer.message : t('dogDieAbsent')} `);
		if (answer.kind === 'error') this.link(line, t('dogDieRetry'), () => void this.ask(true), 'again');
		else this.link(line, t('dogDieGivePage'), () => this.choosePage(), 'page');
	}

	private renderList(parent: HTMLElement, own: string[], subjects: SubjectVotes[], votes: TitleVotes | null): void {
		if (own.length > 0) {
			if (votes) parent.createEl('h4', { text: t('warningsMine') });
			const names = parent.createEl('ul');
			own.forEach(name => names.createEl('li', { text: warningLabel(name) }));
		}
		if (this.media) this.link(parent.createDiv(), t(own.length > 0 ? 'warningsEdit' : 'warningAdd'), () => this.edit(), 'edit');
		if (!votes) return;
		for (const verdict of ['yes', 'mixed', 'no'] as const) {
			const group = subjects.filter(subject => subject.verdict === verdict);
			if (group.length === 0) continue;
			parent.createEl('h4', { text: t(TITLES[verdict]) });
			const list = parent.createEl('ul');
			for (const { subject, votes: about } of group) {
				const line = list.createEl('li', { text: warningLabel(subject) });
				for (const { name, yes, no } of about) {
					const detail = line.createDiv({ cls: 'seen-and-noted-warnings-votes' });
					// Already the name of the line when it was chosen on their site
					if (name !== subject) detail.createSpan({ text: `${name} · `, attr: { lang: 'en' } });
					detail.appendText(t('dogDieVotes', { yes, no }));
				}
				if (verdict !== 'no') this.renderPlaces(line, subject, about.map(({ id }) => id), votes.id);
			}
		}
		const few = subjects.filter(({ verdict }) => verdict === 'few');
		if (few.length > 0) {
			parent.createEl('h4', { text: t('dogDie.few') });
			parent.createDiv({ text: few.map(({ subject }) => warningLabel(subject)).join(', ') });
		}
		const foot = parent.createDiv({ cls: 'seen-and-noted-warnings-state' });
		foot.createDiv({ text: t(this.title.type === 'Series' ? 'dogDieCautionShow' : 'dogDieCaution') });
		const page = foot.createDiv();
		page.createEl('a', { text: votes.name ? `${votes.name}${votes.year ? ` (${votes.year})` : ''}` : t('dogDieItsPage'), href: `${DOG_DIE}/media/${votes.id}` });
		page.appendText(` · ${t('dogDieChecked', { date: formatDate(toLocalDate(new Date(votes.checkedOn))) })}`);
		const actions = foot.createDiv({ cls: 'seen-and-noted-warnings-actions' });
		if (!this.plugin.warningVotes.usesDogDie()) return;
		this.link(actions, t('dogDieAgain'), () => void this.ask(true), 'again');
		this.link(actions, t('dogDieWrong'), () => this.choosePage(), 'page');
	}

	// A show can be watched without the episode where it happens
	private renderPlaces(parent: HTMLElement, subject: string, topics: number[], id: number): void {
		if (this.title.type !== 'Series' || topics.length === 0 || !this.plugin.warningVotes.usesDogDie()) return;
		const name = `episodes ${subject}`;
		const line = parent.createDiv({ cls: 'seen-and-noted-warnings-votes', attr: { role: 'status' } });
		const places = this.places.get(subject);
		// The keyboard stays here while the button turns into its answer
		if (places === 'loading' || Array.isArray(places)) Object.assign(line, { tabIndex: -1 }).dataset['name'] = name;
		if (places === 'loading') return line.setText(t('loading'));
		if (Array.isArray(places)) {
			const names = places.map(({ season, episode }) => episode === null ? t('season', { number: season }) : t('episodeShort', { season, episode }));
			return line.setText(names.length > 0 ? t('dogDieEpisodes', { names: names.join(', ') }) : t('dogDieNoEpisodes'));
		}
		if (places) line.appendText(`${places.message} `);
		this.link(line, t(places ? 'dogDieRetry' : 'dogDieWhichEpisodes'), () => {
			this.places.set(subject, 'loading');
			this.render();
			void this.plugin.dogDie.episodes(id, topics).catch((error: unknown) => ({ message: this.plugin.describeError(error) })).then(found => {
				this.places.set(subject, found);
				this.render();
			});
		}, name);
	}

	private edit(): void {
		if (this.media) new WarningsModal(this.plugin, this.media).open();
	}

	private choosePage(): void {
		const key = dogDieKey(this.title);
		new DogDiePageModal(this.plugin, this.title.titles[this.title.titles.length - 1] ?? '', key in this.plugin.settings.dogDiePages, id => {
			const { [key]: _, ...others } = this.plugin.settings.dogDiePages;
			this.plugin.settings.dogDiePages = id === null ? others : { ...others, [key]: id };
			void this.plugin.keepSettings();
			void this.ask(true);
		}).open();
	}
}

// Which page of their site is about this title
class DogDiePageModal extends ModuleModal {
	constructor(plugin: ScreenModule, private readonly title: string, private readonly isChosen: boolean, private readonly onPick: (id: number | null) => void) {
		super(plugin);
	}

	onOpen(): void {
		const { contentEl, title } = this;
		this.modalEl.addClass('seen-and-noted-window');
		this.setTitle(t('dogDiePage', { title }));
		contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('dogDiePageHelp') });
		contentEl.createEl('a', { text: t('dogDieSearch'), href: `${DOG_DIE}/search?q=${encodeURIComponent(title)}` });
		let id: number | null = null;
		let save: ButtonComponent | null = null;
		const pick = (value: number | null) => {
			this.close();
			this.onPick(value);
		};
		new Setting(contentEl).setClass('seen-and-noted-own-warning').setName(t('dogDiePageLink')).addText(text => {
			text.setPlaceholder(`${DOG_DIE}/media/…`).onChange(value => {
				id = itemNumber(value);
				save?.setDisabled(id === null);
			});
			text.inputEl.setAttribute('aria-label', t('dogDiePageLink'));
			text.inputEl.addEventListener('keydown', event => {
				if (event.key !== 'Enter' || event.isComposing || id === null) return;
				event.preventDefault();
				pick(id);
			});
			window.setTimeout(() => { text.inputEl.focus(); });
		});
		const buttons = buttonLine(contentEl);
		if (this.isChosen) buttons.addButton(button => button.setButtonText(t('dogDieAutomatic')).onClick(() => pick(null)));
		buttons.addButton(button => button.setButtonText(t('dogDieNoPage')).onClick(() => pick(0)));
		buttons.addButton(button => {
			button.setButtonText(t('ownStatusSave')).setCta().setDisabled(true).onClick(() => { if (id !== null) pick(id); });
			save = button;
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

// One of their 280 subjects or so
export class TopicPicker extends ModuleFuzzyModal<Topic> {
	constructor(plugin: ScreenModule, private readonly topics: Topic[], private readonly onPick: (topic: Topic) => void) {
		super(plugin);
		this.setPlaceholder(t('dogDieTopicSearch'));
	}

	getItems(): Topic[] {
		return this.topics;
	}

	getItemText({ name }: Topic): string {
		return name;
	}

	onChooseItem(topic: Topic): void {
		this.onPick(topic);
	}
}
