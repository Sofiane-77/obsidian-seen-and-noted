import { Notice } from 'obsidian';
import { toLocalDate } from '../domain/dates';
import { type Media } from '../domain/media';
import { shortList } from '../domain/text';
import { t } from '../i18n';
import { type Arrival } from './availability';
import { releases } from './schedule';
import { newsSince, releaseNews } from '../domain/releaseNews';
import { JellyfinError } from '../providers/jellyfin';
import { SERVICES, type News } from './autoSync';
import { PlayerError } from '../providers/pairing';
import type { ScreenModule } from '../module';

// The day of the last message about what came out
const LAST_NEWS = 'seen-and-noted-news';

// What is looked at in the background, once a day, and what it tells
export class DailyChecks {
	constructor(private readonly plugin: ScreenModule) {}

	// In the background, a problem stays silent: the next hour tries again
	// Once a day, after the start of Obsidian has calmed down
	watch(): void {
		const { plugin } = this;
		const start = window.setTimeout(() => void plugin.track(this.checkDaily()), 10_000);
		plugin.register(() => window.clearTimeout(start));
		plugin.registerInterval(window.setInterval(() => void plugin.track(this.checkDaily()), 60 * 60 * 1000));
	}

	private async checkDaily(): Promise<void> {
		await this.checkPlatforms(false);
		if (this.plugin.stopped.aborted) return;
		await this.checkReleases(false);
		if (this.plugin.stopped.aborted) return;
		if (!this.plugin.bulkRunner.isBusy() && !this.plugin.isDamaged) await this.plugin.showKeeper.check(false).catch(error => console.warn('Seen & Noted: shows not updated', error));
		if (this.plugin.settings.autoSync && this.plugin.canSearch() && !this.plugin.bulkRunner.isBusy() && !this.plugin.stopped.aborted) await this.checkServices(false);
	}

	// Only tells what is new: the user chooses what to add
	async checkServices(isAsked: boolean): Promise<void> {
		const result = isAsked
			? await this.plugin.bulkRunner.exclusive(progress => this.plugin.autoSync.check(true, progress))
			: await this.plugin.autoSync.check(false, { update: () => {}, isCancelled: () => this.plugin.stopped.aborted }).catch(() => null);
		if (!result || this.plugin.stopped.aborted) return;
		const { news, errors } = result;
		news.forEach(item => this.announceNews(item));
		if (!isAsked) {
			// Being away or offline is not worth a word, but an access taken back never comes back by itself
			const lost = errors.filter(error => (error instanceof PlayerError || error instanceof JellyfinError) && error.code === 'expired').map(error => this.plugin.describeError(error));
			lost.forEach(text => this.plugin.accounts.sayOnce(text));
			return;
		}
		errors.forEach(error => new Notice(this.plugin.describeError(error)));
		if (news.length === 0 && errors.length === 0) new Notice(t('syncNothing', { names: this.plugin.accounts.connected().map(service => SERVICES[service]).join(', ') }));
	}

	private announceNews({ service, found, names, settle }: News): void {
		const name = SERVICES[service];
		const notice = this.plugin.keep(new Notice(createFragment(fragment => {
			fragment.createEl('strong', { text: t('syncNews', { count: names.length, name }) });
			fragment.createDiv({ text: names.slice(0, 4).join(', ') + (names.length > 4 ? '…' : '') });
			fragment.createDiv({ cls: 'seen-and-noted-notice-actions' }).createEl('button', { text: t('see'), attr: { type: 'button' } })
				.addEventListener('click', () => this.plugin.navigator.openNews({ service, found, names, settle }));
		}), 30_000));
		// Seen or closed by the user. One that went away by itself comes back the next day.
		notice.messageEl.parentElement?.addEventListener('click', () => {
			notice.hide();
			void settle();
		}, { once: true });
	}

	async checkPlatforms(isAsked: boolean): Promise<void> {
		try {
			if (isAsked && this.plugin.settings.platforms.length === 0) return this.plugin.navigator.choosePlatforms();
			if (!isAsked && !await this.plugin.availability.isDue()) return;
			const found = await this.plugin.availability.check(() => this.plugin.stopped.aborted);
			if (this.plugin.stopped.aborted) return;
			if (found.length > 0) {
				this.announce(found);
				this.plugin.library.invalidate();
			} else if (isAsked) new Notice(t('noArrival'));
		} catch (error) {
			if (isAsked && !this.plugin.stopped.aborted) new Notice(this.plugin.describeError(error));
		}
	}

	// Once a day on this.plugin device. Without a connection, it is asked again an hour later.
	async checkReleases(isAsked: boolean): Promise<void> {
		const today = toLocalDate(new Date());
		const last: unknown = this.plugin.app.loadLocalStorage(LAST_NEWS);
		if (!this.plugin.settings.releaseAlerts || !this.plugin.settings.apiKey || (!isAsked && last === today)) return;
		try {
			const since = newsSince(isAsked ? null : last, today);
			const { releases: dates, waiting, failed, error } = await releases(this.plugin, () => this.plugin.stopped.aborted, since);
			if (this.plugin.stopped.aborted || !this.plugin.settings.releaseAlerts) return;
			const news = releaseNews(dates, waiting, since, today);
			if (news.length === 0 && failed > 0) throw error;
			this.plugin.app.saveLocalStorage(LAST_NEWS, today);
			if (news.length > 0) this.tellNews(t('released', { titles: shortList(news.map(({ media, what }) => what ? `${media.title} ${what}` : media.title)) }), news.map(({ media }) => media), 0);
			else if (isAsked) new Notice(t('noRelease'));
		} catch (error) {
			if (isAsked && !this.plugin.stopped.aborted) new Notice(this.plugin.describeError(error));
		}
	}

	private announce(found: Arrival[]): void {
		this.tellNews(t('arrived', { titles: shortList(found.map(({ media, platforms }) => `${media.title} (${platforms.join(', ')})`)) }), found.map(({ media }) => media), 20_000);
	}

	// One title leads to its sheet, several to the tab where they are. Time 0: until it is read
	private tellNews(text: string, items: Media[], time: number): void {
		const [only] = items;
		const notice = this.plugin.keep(new Notice(createFragment(fragment => {
			const row = fragment.createDiv({ cls: 'seen-and-noted-notice' });
			row.createSpan({ text });
			if (!only || (items.length > 1 && !this.plugin.shows('upcoming'))) return;
			row.createEl('button', { text: t('see'), attr: { type: 'button' } }).addEventListener('click', () => {
				notice.hide();
				if (items.length === 1) this.plugin.navigator.openSheet({ kind: 'media', path: only.path });
				else void this.plugin.navigator.openUpcoming();
			});
		}), time));
		notice.messageEl.addClass('seen-and-noted-message');
	}
}
