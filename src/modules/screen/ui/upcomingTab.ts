import { pictureUrl } from '../domain/poster';
import { plansOf } from '../domain/plan';
import { toggleFollowed, type NextTitle } from '../domain/follow';
import { formatDate, t } from '../i18n';
import type { ScreenModule } from '../module';
import { followIdeas, type FollowIdea } from '../services/followIdeas';
import type { FollowedNews } from '../services/followed';
import { TmdbError } from '../providers/tmdb';
import { CalendarModal } from './calendarModal';
import { iconButton, renderPoster, section } from './components';
import { renderPlan, renderRow, renderWhen, ScheduleLoader } from './upcoming';

export class UpcomingTab {
	private readonly loader: ScheduleLoader;
	private readonly plans: HTMLElement;
	private readonly arrivals: HTMLElement;
	private readonly followed: HTMLElement;
	private request = 0;
	private readonly ideas: HTMLElement;
	private followedRequest = 0;
	private found: FollowIdea[] | null = null;
	private isLoading = false;
	private isClosed = false;

	constructor(private readonly plugin: ScreenModule, parent: HTMLElement) {
		const element = parent.createDiv({ cls: 'seen-and-noted-upcoming' });
		this.plans = element.createDiv();
		this.arrivals = element.createDiv();
		this.loader = new ScheduleLoader(plugin, element.createDiv(), Infinity, releases => new CalendarModal(plugin, releases).open());
		this.followed = element.createDiv();
		this.ideas = element.createDiv();
		this.refresh();
	}

	refresh(): void {
		this.renderPlans();
		void this.renderArrivals();
		void this.loader.refresh();
		void this.renderFollowed();
		this.renderIdeas();
	}

	// From the notes only: there at once, even offline
	private renderPlans(): void {
		const { plans: parent, plugin } = this;
		parent.empty();
		const plans = plugin.shows('plan') ? plansOf(plugin.library.all()) : [];
		if (plans.length === 0) return;
		const list = section(parent, t('plannedTitles')).createDiv({ cls: 'seen-and-noted-waiting seen-and-noted-coming is-planned' });
		for (const { date, media } of plans) renderWhen(renderPlan(list, plugin, media, date), date);
	}

	private async renderArrivals(): Promise<void> {
		const { arrivals, plugin } = this;
		const request = ++this.request;
		const news = await plugin.availability.news();
		if (request !== this.request) return;
		arrivals.empty();
		if (news.length === 0) return;
		const list = section(arrivals, t('arrivals')).createDiv({ cls: 'seen-and-noted-waiting' });
		for (const { media, platforms, since } of news) {
			const row = renderRow(list, plugin, media, `${platforms.join(', ')} · ${t('arrivedOn', { date: formatDate(since) })}`);
			iconButton(row, 'x', t('dismissArrival', { title: media.title }), () => void plugin.run(async () => {
				await plugin.availability.dismiss(media);
				await this.renderArrivals();
			}));
		}
	}

	// Keeps what is on screen until the new answer is there
	private async renderFollowed(): Promise<void> {
		const { followed: parent, plugin } = this;
		const request = ++this.followedRequest;
		if (!plugin.shows('follow') || plugin.settings.followed.length === 0) return void parent.empty();
		const news = await plugin.followedNews();
		if (request !== this.followedRequest) return;
		parent.empty();
		this.renderNews(section(parent, t('followedPeople')), news);
	}

	private renderNews(parent: HTMLElement, { titles, failed, error }: FollowedNews): void {
		const { plugin } = this;
		// Also the way to stop following someone
		const chips = parent.createDiv({ cls: 'seen-and-noted-chips' });
		for (const { id, name } of [...plugin.settings.followed].sort((a, b) => a.name.localeCompare(b.name))) {
			chips.createEl('button', { text: name, attr: { type: 'button' } }).addEventListener('click', () => plugin.navigator.openSheet({ kind: 'person', id }));
		}
		if (failed.length > 0) parent.createEl('p', { cls: 'seen-and-noted-muted', text: t('followFailed', { names: failed.map(({ name }) => name).join(', '), reason: error instanceof TmdbError && error.code === 'not-found' ? t('personGone') : plugin.describeError(error) }) });
		else if (titles.length === 0) parent.createEl('p', { cls: 'seen-and-noted-muted', text: t('followedNothing') });
		if (titles.length === 0) return;
		const list = parent.createDiv({ cls: 'seen-and-noted-waiting' });
		for (const title of titles) this.renderNext(list, title);
	}

	// By itself for someone who follows nobody, on demand for the others
	private renderIdeas(): void {
		const { ideas: parent, plugin } = this;
		const { apiKey, followed } = plugin.settings;
		if (this.isLoading) return;
		parent.empty();
		if (!plugin.shows('followIdeas') || !apiKey) return;
		if (!this.found) {
			if (followed.length === 0) void this.loadIdeas();
			else parent.createEl('button', { text: t('whoToFollow'), attr: { type: 'button' } }).addEventListener('click', () => void this.loadIdeas());
			return;
		}
		const left = this.found.filter(({ id }) => !followed.some(person => person.id === id));
		if (left.length === 0) return;
		const element = section(parent, t('peopleYouLike'));
		element.createEl('p', { cls: 'seen-and-noted-muted', text: t('peopleYouLikeHelp') });
		const list = element.createDiv({ cls: 'seen-and-noted-waiting is-cards' });
		for (const { id, name, photoPath, count, next } of left) {
			const row = list.createDiv({ cls: 'seen-and-noted-release' });
			const button = row.createEl('button', { cls: 'seen-and-noted-result', attr: { type: 'button' } });
			renderPoster(button, photoPath && pictureUrl(photoPath, 'w185'), '');
			const text = button.createDiv({ cls: 'seen-and-noted-result-text' });
			text.createDiv({ cls: 'seen-and-noted-card-title', text: name });
			text.createDiv({ cls: 'seen-and-noted-facts', text: t('titlesSeen', { count }) });
			if (next) {
				text.createDiv({ cls: 'seen-and-noted-facts is-one-line', text: t('nextTitle', { title: next.title }), attr: { title: next.title } });
				text.createDiv({ cls: 'seen-and-noted-facts', text: formatDate(next.date) });
			}
			button.addEventListener('click', () => plugin.navigator.openSheet({ kind: 'person', id }));
			row.createEl('button', { text: t('follow'), attr: { type: 'button', 'aria-label': `${t('follow')} ${name}` } }).addEventListener('click', () => {
				plugin.settings.followed = toggleFollowed(plugin.settings.followed, { id, name });
				void plugin.saveSettings();
			});
		}
	}

	private async loadIdeas(): Promise<void> {
		const { ideas: parent, plugin } = this;
		this.isLoading = true;
		parent.setText(t('loading'));
		let problem = '';
		try {
			this.found = await followIdeas(plugin, () => this.isClosed);
		} catch (error) {
			problem = plugin.describeError(error);
		}
		this.isLoading = false;
		if (this.isClosed) return;
		if (problem) parent.setText(problem);
		else this.renderIdeas();
	}

	private renderNext(parent: HTMLElement, { type, id, title, posterPath, date, people }: NextTitle): void {
		const { plugin } = this;
		const row = parent.createDiv({ cls: 'seen-and-noted-release' });
		const button = row.createEl('button', { cls: 'seen-and-noted-result', attr: { type: 'button' } });
		renderPoster(button, posterPath && pictureUrl(posterPath, 'w185'), '');
		const text = button.createDiv({ cls: 'seen-and-noted-result-text' });
		text.createDiv({ cls: 'seen-and-noted-card-title', text: title });
		const parts = (['director', 'creator', 'writer', 'cast'] as const).flatMap(part => {
			const names = people.filter(person => person.part === part).map(({ name }) => name);
			return names.length > 0 ? [t(`part.${part}`, { names: names.join(', ') })] : [];
		});
		text.createDiv({ cls: 'seen-and-noted-facts', text: [formatDate(date), ...parts].join(' · ') });
		button.addEventListener('click', () => plugin.navigator.openSheet({ kind: 'title', type, id }));
		// Once added, the calendar has it
		const add = iconButton(row, 'bookmark-plus', `${t('toWatchlist')} ${title}`, () => {
			add.disabled = true;
			void plugin.run(() => plugin.titles.addTitle(type, id, { status: 'Watchlist', rating: null, watched: [] })).then(isAdded => { add.disabled = isAdded; });
		});
	}

	destroy(): void {
		this.isClosed = true;
		this.request++;
		this.followedRequest++;
		this.loader.destroy();
	}
}
