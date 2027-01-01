import { ModuleModal } from '../../../core/modal';
import { pictureUrl } from '../domain/poster';
import { Notice, setIcon, type EventRef } from 'obsidian';
import { toLocalDate } from '../domain/dates';
import { findDuplicates, findGaps, findSuspicion, seenTooEarly, type Gap, type Suspicion } from '../domain/health';
import type { Media } from '../domain/media';
import { formatDate, t } from '../i18n';
import type { ScreenModule } from '../module';
import { runPool } from '../../../core/pool';
import { TmdbError } from '../providers/tmdb';
import { AddModal } from './addModal';
import { renderPoster, section } from './components';
import { MergeModal, noteFacts } from './mergeModal';

// Nothing is changed without a click. What the user confirms is not shown again.
export class HealthModal extends ModuleModal {
	private event: EventRef | null = null;
	private isClosed = false;
	private isChecking = false;
	private failure = '';
	private failed = 0;
	private readonly suspicions = new Map<string, Suspicion>();
	private progress!: HTMLElement;
	private list!: HTMLElement;

	constructor(private readonly plugin: ScreenModule) {
		super(plugin);
	}

	onOpen(): void {
		this.modalEl.addClass('seen-and-noted-modal');
		this.setTitle(t('health'));
		this.contentEl.createEl('p', { cls: 'seen-and-noted-muted', text: t('healthDescription') });
		this.progress = this.contentEl.createDiv({ cls: 'seen-and-noted-health-progress', attr: { 'aria-live': 'polite' } });
		this.list = this.contentEl.createDiv();
		this.event = this.plugin.library.on('changed', () => this.render());
		this.isChecking = true;
		this.render();
		void this.check();
	}

	onClose(): void {
		this.isClosed = true;
		if (this.event) this.plugin.library.offref(this.event);
		this.contentEl.empty();
	}

	// What the user removed from the notes is not missing
	private gaps(media: Media): Gap[] {
		return findGaps(media, name => this.plugin.library.properties().isHidden(name));
	}

	private key(media: Media): string {
		return `${media.path}|${media.type}|${media.tmdbId}`;
	}

	private isVerified(kind: string, media: Media): boolean {
		return this.plugin.settings.verified.includes(`${kind}|${this.key(media)}`);
	}

	private async verify(kind: string, media: Media): Promise<void> {
		this.plugin.settings.verified = [...this.plugin.settings.verified, `${kind}|${this.key(media)}`];
		await this.plugin.saveSettings();
	}

	private async check(): Promise<void> {
		const { tmdb, library } = this.plugin;
		const today = toLocalDate(new Date());
		const items = library.all().filter(media => media.tmdbId !== null && !this.isVerified('title', media));
		const bar = this.progress.createEl('progress', { cls: 'seen-and-noted-progress', attr: { max: items.length, value: 0, 'aria-label': t('health') } });
		let done = 0;
		// No key or no connection: the other titles would fail too
		let isHopeless = false;
		const { done: checked } = await runPool(items, 4, async media => {
			try {
				const candidates = await tmdb.candidates(media.title, null, media.type, this.plugin.language());
				const votes = candidates.find(({ id }) => id === media.tmdbId)?.votes ?? (await tmdb.details(media.type, media.tmdbId ?? 0)).vote_count ?? null;
				const suspicion = findSuspicion(media, candidates, votes, today);
				if (suspicion) this.suspicions.set(this.key(media), suspicion);
			} catch (error) {
				// Not a failure: something the user can repair
				if (error instanceof TmdbError && error.code === 'not-found') {
					this.suspicions.set(this.key(media), { reason: 'gone', votes: null, seenOn: null, better: null });
					return;
				}
				this.failure ||= this.plugin.describeError(error);
				isHopeless ||= error instanceof TmdbError && ['missing-key', 'invalid-key', 'offline'].includes(error.code);
				throw error;
			} finally {
				bar.value = ++done;
			}
		}, () => this.isClosed || isHopeless);
		if (this.isClosed) return;
		this.failed = items.length - checked;
		this.isChecking = false;
		this.progress.empty();
		if (this.failed > 0) this.progress.setText(t('partial', { count: this.failed, reason: this.failure }));
		this.render();
	}

	private render(): void {
		const { plugin } = this;
		const items = plugin.library.all();
		const scroll = this.modalEl.scrollTop;
		this.list.empty();

		const suspects = items.flatMap(media => {
			if (this.isVerified('title', media)) return [];
			const seenOn = seenTooEarly(media);
			const suspicion = this.suspicions.get(this.key(media)) ?? (seenOn ? { reason: 'early' as const, votes: null, seenOn, better: null } : null);
			return suspicion && media.tmdbId !== null ? [{ media, suspicion }] : [];
		});
		const order = ['gone', 'homonym', 'early', 'unknown'];
		suspects.sort((a, b) => order.indexOf(a.suspicion.reason) - order.indexOf(b.suspicion.reason));
		const duplicates = findDuplicates(items);
		// Its number comes with the merge
		const twins = new Set(duplicates.flat());
		const unlinked = items.filter(media => media.tmdbId === null && !twins.has(media) && !this.isVerified('title', media));
		const incomplete = items.filter(media => media.tmdbId !== null && this.gaps(media).length > 0 && !this.isVerified('gaps', media));
		const offline = plugin.settings.offlinePosters ? items.filter(media => plugin.posters.isMissing(media)) : [];

		if (suspects.length > 0) {
			const parent = section(this.list, t('healthSuspects'), String(suspects.length));
			for (const { media, suspicion } of suspects) this.renderSuspect(parent, media, suspicion);
		}
		if (unlinked.length > 0) {
			const parent = section(this.list, t('healthUnlinked'), String(unlinked.length));
			for (const media of unlinked) {
				const actions = this.renderRow(parent, media, t('healthUnlinkedReason'));
				this.button(actions, t('healthSearch'), () => this.pick(media), true);
				this.button(actions, t('healthIgnore'), () => this.verify('title', media));
			}
		}
		if (duplicates.length > 0) {
			const parent = section(this.list, t('healthDuplicates'), String(duplicates.length));
			for (const group of duplicates) {
				for (const media of group) {
					const actions = this.renderRow(parent, media, noteFacts(media));
					this.button(actions, t('openNote'), () => plugin.navigator.openNote(media, true));
					this.trashButton(actions, media);
				}
				this.button(parent.createDiv({ cls: 'seen-and-noted-actions seen-and-noted-health-merge' }), t('mergeThese', { count: group.length }), () => new MergeModal(plugin, group).open(), true);
			}
		}
		if (incomplete.length > 0) {
			const parent = section(this.list, t('healthGaps'), String(incomplete.length));
			this.button(parent.createDiv({ cls: 'seen-and-noted-actions' }), t('healthFillAll'), () => this.fill(incomplete), true);
			for (const media of incomplete) {
				const actions = this.renderRow(parent, media, this.gaps(media).map(gap => t(`gap.${gap}`)).join(', '));
				this.button(actions, t('healthIgnore'), () => this.verify('gaps', media));
			}
		}
		if (offline.length > 0) {
			const parent = section(this.list, t('healthPosters'), String(offline.length));
			parent.createEl('p', { cls: 'seen-and-noted-muted', text: t('healthPostersReason') });
			this.button(parent.createDiv({ cls: 'seen-and-noted-actions' }), t('healthDownload'), () => plugin.pictures.downloadPosters(), true);
		}

		if (!this.list.hasChildNodes()) {
			const text = this.isChecking ? t('healthChecking') : this.failed > 0 ? '' : t('healthFine', { count: items.length });
			if (text) this.list.createDiv({ cls: 'seen-and-noted-empty', text });
		}
		this.modalEl.scrollTop = scroll;
	}

	private renderSuspect(parent: HTMLElement, media: Media, { reason, votes, seenOn, better }: Suspicion): void {
		const text = reason === 'gone' ? t('healthGone') : reason === 'homonym' ? t('healthHomonym', { votes: votes ?? 0 })
			: reason === 'early' ? t('healthEarly', { seen: formatDate(seenOn ?? ''), release: formatDate(media.releaseDate ?? '') })
				: t('healthUnknown', { votes: votes ?? 0 });
		const actions = this.renderRow(parent, media, text);
		if (better) {
			const choice = createDiv({ cls: 'seen-and-noted-health-better' });
			setIcon(choice.createSpan(), 'arrow-right');
			renderPoster(choice, better.posterPath ? pictureUrl(better.posterPath, 'w185') : null, '');
			const about = choice.createDiv();
			about.createDiv({ cls: 'seen-and-noted-card-title', text: `${better.title} (${better.year || '—'})` });
			about.createDiv({ cls: 'seen-and-noted-facts', text: t('votes', { votes: better.votes }) });
			actions.before(choice);
			this.button(actions, t('healthReplace'), () => this.replace(media, better.id), true);
		}
		if (reason === 'gone') {
			this.button(actions, t('healthSearch'), () => this.pick(media), true);
			this.button(actions, t('healthIgnore'), () => this.verify('title', media));
			return;
		}
		// Next to another film, "the right one" could mean either
		this.button(actions, t(better ? 'healthKeep' : 'healthRight'), () => this.verify('title', media));
		this.button(actions, t('healthSearch'), () => this.pick(media));
	}

	private renderRow(parent: HTMLElement, media: Media, reason: string): HTMLElement {
		const row = parent.createDiv({ cls: 'seen-and-noted-health-row' });
		renderPoster(row, this.plugin.posters.source(media, 'w185'), '');
		const text = row.createDiv({ cls: 'seen-and-noted-health-text' });
		const title = text.createEl('button', { cls: 'seen-and-noted-link', text: `${media.title} (${media.year ?? '—'})`, attr: { type: 'button' } });
		title.addEventListener('click', () => this.plugin.navigator.openSheet({ kind: 'media', path: media.path }));
		text.createDiv({ cls: 'seen-and-noted-facts', text: reason });
		return text.createDiv({ cls: 'seen-and-noted-actions' });
	}

	private button(parent: HTMLElement, text: string, action: () => unknown, isMain = false): void {
		const button = parent.createEl('button', { cls: isMain ? 'mod-cta' : '', text, attr: { type: 'button' } });
		button.addEventListener('click', () => {
			button.disabled = true;
			void this.plugin.run(async () => { await action(); }).then(() => { button.disabled = false; });
		});
	}

	// Two clicks: a note can hold more than what is shown here
	private trashButton(parent: HTMLElement, media: Media): void {
		const button = parent.createEl('button', { text: t('healthTrash'), attr: { type: 'button' } });
		button.addEventListener('click', () => {
			if (!button.hasClass('mod-warning')) {
				button.addClass('mod-warning');
				button.setText(t('healthTrashConfirm'));
				return;
			}
			void this.plugin.run(() => this.plugin.library.notes.trash(media, true));
		});
	}

	private async replace(media: Media, id: number): Promise<void> {
		new Notice(t('replaced', { title: await this.plugin.updates.replaceTitle(media, id) }));
	}

	private pick(media: Media): void {
		new AddModal(this.plugin, media.title, { type: media.type, onPick: id => void this.plugin.run(() => this.replace(media, id)) }).open();
	}

	private async fill(items: Media[]): Promise<void> {
		const count = await this.plugin.updates.fillAll(items);
		if (count !== null) new Notice(t('refreshed', { count }));
	}
}
