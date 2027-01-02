import { ACCOUNT_IDS, type AccountId } from '../providers/account';
import { AnimeAccountClient } from '../providers/animeAccount';
import { placeParts } from '../domain/anime';
import { newTitle, type ImportedTitle } from '../domain/importedTitle';
import { toLocalDate } from '../domain/dates';
import { MOVIE } from '../domain/plays';
import { afterSending, doubtsOf, joinKnown, knownOf, localTitle, remoteKey, settled, whatToSend, type Known, type LocalTitle, type Outgoing, type SiteRules, type ViewingDoubt } from '../domain/remote';
import type { ScreenModule } from '../module';
import type { TitleDetails } from './titleDetails';
import type { Library } from '../library';
import type { SeenAndNotedSettings } from '../settings';
import type { Accounts } from './accounts';
import type { JsonFile } from './jsonFile';
import type { NoteStore } from './noteStore';
import type { Progress } from './bulkRunner';

// What each account has, as far as we know. A file of the plugin, next to the one of the daily check.
interface Memory {
	stamp: string;
	date: string;
	known: Record<string, Known>;
	// Every viewing was read there, with its day
	hasPlays?: boolean;
	// The user has sent all that the plugin knows how to send now. Before that, nothing old leaves by itself.
	isAgreed?: boolean;
}
export type State = Partial<Record<AccountId, Memory>>;

// isAlone: nobody is looking. seenAgain: titles whose doubtful viewings are new ones, by their key.
export interface PlanOptions { isAlone?: boolean; seenAgain?: ReadonlySet<string> }

export interface SendReport { sent: number; unknown: string[] }

// All that sending to an account may touch. The client of each one is read when it is needed.
export interface SenderNeeds extends Pick<ScreenModule, AccountId | 'stopped' | 'track'> {
	library: Pick<Library, 'all' | 'find'> & { notes: Pick<NoteStore, 'frontmatter'> };
	details: Pick<TitleDetails, 'seasonsOf'>;
	accounts: Pick<Accounts, 'uses' | 'announceSending' | 'tellLost'>;
	settings: Pick<SeenAndNotedSettings, 'autoSend' | 'sendParts'>;
}

const AFTER_A_CHANGE = 15_000;
// More than this at once is an import or a big cleaning: the user looks at it first
const ALONE = 30;

export class Sender {
	private state: State | null = null;
	private timer = 0;
	private isRunning = false;

	constructor(private readonly plugin: SenderNeeds, private readonly file: JsonFile<State>) {}

	private async load(): Promise<State> {
		if (this.state) return this.state;
		// Unreadable: the account is read again
		const saved = await this.file.read();
		return this.state ??= saved ?? {};
	}

	private async save(service: AccountId, memory: Memory | undefined): Promise<void> {
		const state = await this.load();
		if (memory) state[service] = memory;
		else delete state[service];
		await this.file.write(state);
	}

	async forget(service: AccountId): Promise<void> {
		if ((await this.load())[service]) await this.save(service, undefined);
	}

	// Asks the account what it has, only when something moved there. Null: stopped
	private async refresh(service: AccountId, progress: Progress): Promise<Memory | null> {
		const { plugin } = this;
		const before = (await this.load())[service];
		const { keepsEpisodes } = plugin[service].rules as SiteRules;
		// Kept by an older version, without the viewings of the episodes: everything is read again
		const since = keepsEpisodes && !before?.hasPlays ? '' : before?.stamp ?? '';
		const reading = await plugin[service].library({ since, isCancelled: progress.isCancelled });
		if (!reading) return null;
		const known: Record<string, Known> = reading.isPart ? { ...before?.known } : {};
		for (const title of reading.titles) {
			const key = title.tmdbId !== null && title.type ? remoteKey({ type: title.type, tmdbId: title.tmdbId }) : title.imdbId;
			if (key) known[key] = joinKnown(before?.known[key], knownOf(await this.placed(title)));
		}
		// Only what is in its history was seen: a title can be rated there without it
		if (reading.plays) for (const [key, title] of Object.entries(known)) {
			title.plays = reading.plays[key] ?? {};
			title.episodes = Object.keys(title.plays).filter(name => name !== MOVIE);
		}
		const memory: Memory = { stamp: reading.newest, date: toLocalDate(new Date()), known, ...(reading.plays || (reading.isPart && before?.hasPlays) ? { hasPlays: true } : {}), ...(before?.isAgreed ? { isAgreed: true } : {}) };
		await this.save(service, memory);
		return memory;
	}

	// The seasons of an anime site, on the numbers of TMDB. Only for the shows of the library.
	private async placed(title: ImportedTitle): Promise<ImportedTitle> {
		if (title.parts.length === 0 || title.tmdbId === null || !this.plugin.library.find('Series', title.tmdbId)) return title;
		return newTitle({ ...title, parts: [], episodes: placeParts(title.parts, await this.plugin.details.seasonsOf(title.tmdbId)).episodes });
	}

	private rulesOf(service: AccountId, { isAgreed }: Memory, isAlone: boolean): SiteRules {
		const { rules } = this.plugin[service];
		return isAlone && !isAgreed ? { ...rules, keepsEpisodes: false } : rules;
	}

	private async missing(service: AccountId, memory: Memory, { isAlone = false, seenAgain }: PlanOptions): Promise<{ items: Outgoing[]; same: LocalTitle[] }> {
		const { plugin } = this;
		const { sendParts } = plugin.settings;
		const client = plugin[service];
		const { known } = memory, rules = this.rulesOf(service, memory, isAlone);
		const items: Outgoing[] = [], same: LocalTitle[] = [];
		for (const media of plugin.library.all()) {
			const title = localTitle(media, plugin.library.notes.frontmatter(media));
			if (!title || (client instanceof AnimeAccountClient && (await client.partsOf(title)).length === 0)) continue;
			const item = whatToSend(title, known[remoteKey(title)] ?? known[title.imdbId], rules, seenAgain?.has(remoteKey(title)));
			const wanted: Outgoing | null = item && {
				...item, ...(sendParts.viewings ? {} : { days: [], episodes: [], isUndated: false, isWithoutViewings: true }), rating: sendParts.ratings && item.rating !== null && (!(client instanceof AnimeAccountClient) || await client.takesRating(title)) ? item.rating : null, status: sendParts.statuses ? item.status : '', parts: sendParts.ratings ? item.parts ?? [] : [],
			};
			if (wanted && (wanted.days.length + wanted.episodes.length > 0 || wanted.isUndated || wanted.rating !== null || wanted.status || wanted.parts?.length)) items.push(wanted);
			else same.push(title);
		}
		return { items, same };
	}

	// What the account does not have yet. Nothing is sent. Null: stopped
	async plan(service: AccountId, progress: Progress, options: PlanOptions = {}): Promise<Outgoing[] | null> {
		const memory = await this.refresh(service, progress);
		if (!memory) return null;
		const { items, same } = await this.missing(service, memory, options);
		if (!options.isAlone && items.length === 0) memory.isAgreed = true;
		await this.settle(service, memory, same);
		return progress.isCancelled() ? null : items;
	}

	// What the last plan left out, for the user to say
	async doubts(service: AccountId): Promise<{ title: LocalTitle; doubts: ViewingDoubt[] }[]> {
		const { library, settings } = this.plugin;
		const { known = {} } = (await this.load())[service] ?? {};
		const rules: SiteRules = this.plugin[service].rules;
		if (!settings.sendParts.viewings || !rules.countsAgain) return [];
		return library.all().flatMap(media => {
			const title = localTitle(media, library.notes.frontmatter(media));
			const doubts = title ? doubtsOf(title, known[remoteKey(title)] ?? known[title.imdbId], rules) : [];
			return title && doubts.length > 0 ? [{ title, doubts }] : [];
		});
	}

	// The account and the note agree, or the user leaves them as they are: only the next change counts
	private async settle(service: AccountId, memory: Memory, titles: LocalTitle[]): Promise<void> {
		for (const title of titles) {
			const key = remoteKey(title) in memory.known ? remoteKey(title) : title.imdbId;
			const known = memory.known[key];
			if (known) memory.known[key] = settled(title, known);
		}
		await this.save(service, memory);
	}

	async send(service: AccountId, planned: Outgoing[], progress: Progress, isAlone = false): Promise<SendReport> {
		const memory = (await this.load())[service] ?? { stamp: '', date: '', known: {} };
		const report: SendReport = { sent: 0, unknown: [] };
		const items = planned.map(item => this.notYet(item, memory, this.rulesOf(service, memory, isAlone)));
		if (!isAlone) memory.isAgreed = true;
		await this.plugin[service].send(items, {
			isCancelled: progress.isCancelled, onProgress: progress.update,
			// Written as it goes: stopped halfway, nothing leaves twice
			onSent: async ({ done, unknown }) => {
				for (const item of [...done, ...unknown]) {
					const key = remoteKey(item.title);
					memory.known[key] = afterSending(item, memory.known[key] ?? memory.known[item.title.imdbId]);
				}
				report.sent += done.length;
				report.unknown.push(...unknown.map(({ title }) => title.title));
				await this.save(service, memory);
			},
		});
		// What has just moved there is ours
		memory.stamp = await this.plugin[service].activity().catch(() => memory.stamp);
		await this.save(service, memory);
		return report;
	}

	// What left since the list was made does not leave twice
	private notYet(item: Outgoing, { known }: Memory, rules: SiteRules): Outgoing {
		const now = whatToSend(item.title, known[remoteKey(item.title)] ?? known[item.title.imdbId], rules, true);
		return {
			...item, days: item.days.filter(day => now?.days.includes(day)), isUndated: item.isUndated && now?.isUndated === true,
			episodes: item.episodes.filter(({ season, number, date }) => now?.episodes.some(other => other.season === season && other.number === number && other.date === date)),
		};
	}

	private wanted(): AccountId[] {
		return ACCOUNT_IDS.filter(service => this.plugin.accounts.uses(service) && this.plugin.settings.autoSend.includes(service));
	}

	// A note has just changed. A moment later: a rating is often followed by a date.
	onChange(): void {
		if (this.wanted().length === 0) return;
		window.clearTimeout(this.timer);
		if (!this.plugin.stopped.aborted) this.timer = window.setTimeout(() => void this.plugin.track(this.sendAlone()), AFTER_A_CHANGE);
	}

	stop(): void {
		window.clearTimeout(this.timer);
	}

	private async sendAlone(): Promise<void> {
		if (this.isRunning) return this.onChange();
		this.isRunning = true;
		const progress: Progress = { update: () => {}, isCancelled: () => this.plugin.stopped.aborted };
		try {
			for (const service of this.wanted()) {
				const memory = (await this.load())[service];
				// The first time is always with the user
				if (!memory) continue;
				try {
					const { items, same } = await this.missing(service, memory, { isAlone: true });
					if (items.length === 0) {
						await this.settle(service, memory, same);
						continue;
					}
					// Another device of the user may have sent it already
					const checked = await this.plan(service, progress, { isAlone: true });
					if (!checked || checked.length === 0) continue;
					if (checked.length > ALONE) this.plugin.accounts.announceSending(service, checked.length);
					else await this.send(service, checked, progress, true);
				} catch (error) {
					this.plugin.accounts.tellLost(error);
				}
			}
		} finally {
			this.isRunning = false;
		}
	}
}
