import { ACCOUNT_IDS, type AccountId } from '../providers/account';
import { toLocalDate } from '../domain/dates';
import { hash } from '../domain/exportDiff';
import type { ImportedTitle } from '../domain/importedTitle';
import { previewImport } from '../domain/importPreview';
import { readJellyfin } from '../domain/jellyfin';
import { readPlayer } from '../domain/player';
import { matchTitles, nameOf, noteOf, type MatchResult } from './importer';
import { JellyfinError, type ReadingOptions } from '../providers/jellyfin';
import type { ScreenModule } from '../module';
import type { ImporterNeeds } from './importer';
import type { JsonFile } from './jsonFile';
import type { Progress } from './bulkRunner';
import { PlayerError } from '../providers/pairing';

type AutoSyncNeeds = ImporterNeeds & Pick<ScreenModule, AccountId | 'accounts' | 'jellyfin' | 'nuvio' | 'stremio'>;

export const SERVICES = { stremio: 'Stremio', nuvio: 'Nuvio', jellyfin: 'Jellyfin', trakt: 'Trakt', simkl: 'Simkl', mal: 'MyAnimeList', anilist: 'AniList' } as const;
export type Service = keyof typeof SERVICES;
export const isAccount = (service: Service): service is AccountId => (ACCOUNT_IDS as readonly string[]).includes(service);
export const SERVICE_NAMES = Object.keys(SERVICES) as Service[];

interface Memory {
	// Day of the last answer
	date: string;
	since: number | string;
	// The choices these titles were read with
	choices: string;
	// What the user was already told, by title
	known: Record<string, string>;
}
export type State = Partial<Record<Service, Memory>>;

export interface News {
	service: Service;
	found: MatchResult;
	names: string[];
	// The user has seen it: not to be told again
	settle: () => Promise<void>;
}

const keyOf = ({ type, imdbId, tmdbId, title, year }: ImportedTitle) => imdbId || `${type ?? ''}-${tmdbId ?? `${title}-${year ?? ''}`}`;
// The services say nothing of these ones: with them, all that was already told would look new after an update
const UNSAID: (keyof ImportedTitle)[] = ['language', 'isFavorite', 'isRewatch', 'started', 'extras', 'from', 'text', 'isOnlyListed'];
export const hashOf = (title: ImportedTitle) => hash(JSON.stringify(title, (key, value: unknown) => (UNSAID as string[]).includes(key) ? undefined : value));

// Looks at the services the user is connected to and tells what is new. Its memory is a file of the plugin: it never writes a note.
export class AutoSync {
	private state: State | null = null;
	private running = false;

	constructor(private readonly plugin: AutoSyncNeeds, private readonly file: JsonFile<State>) {}

	private async load(): Promise<State> {
		if (this.state) return this.state;
		// Unreadable: start again
		const saved = await this.file.read();
		return this.state ??= saved ?? {};
	}

	private async save(service: Service, memory: Memory | undefined): Promise<void> {
		const state = await this.load();
		if (memory) state[service] = memory;
		else delete state[service];
		await this.file.write(state);
	}

	// Another account: nothing was said about it yet
	async forget(service: Service): Promise<void> {
		if ((await this.load())[service]) await this.save(service, undefined);
	}

	private async read(service: Service, options: ReadingOptions, since: number | string): Promise<{ titles: ImportedTitle[]; newest: number | string } | null> {
		const { plugin } = this;
		const { addUnseen, openedMinutes } = plugin.settings;
		const choices = { withUnseen: addUnseen[service] !== false, minutes: openedMinutes, language: plugin.language() };
		if (isAccount(service)) return plugin[service].library({ ...options, since: String(since || '') });
		if (service === 'jellyfin') {
			const library = await plugin.jellyfin.library(options);
			return library && { titles: readJellyfin(library, { ...choices, favorites: '' }), newest: 0 };
		}
		if (service === 'nuvio') {
			const titles = await plugin.nuvio.library(options);
			return titles && { titles: readPlayer(titles, choices), newest: 0 };
		}
		const reading = await plugin.stremio.library({ ...options, since: Number(since) || 0 });
		return reading && { titles: readPlayer(reading.titles, choices), newest: reading.newest };
	}

	private async look(service: Service, progress: Progress, isAsked: boolean): Promise<News | null> {
		const { plugin } = this;
		const { settings } = plugin;
		const choices = `${settings.addUnseen[service]}-${settings.openedMinutes}`;
		const before = (await this.load())[service];
		const today = toLocalDate(new Date());
		if (!isAsked && before?.date === today) return null;
		const isSame = !isAsked && before?.choices === choices;
		const reading = await this.read(service, { isCancelled: progress.isCancelled }, isSame ? before.since : 0).catch((error: unknown) => {
			if ((error instanceof PlayerError || error instanceof JellyfinError) && error.code === 'empty') return { titles: [], newest: 0 };
			throw error;
		});
		if (!reading || !plugin.accounts.uses(service)) return null;
		const told = before?.known ?? {};
		const titles = isAsked ? reading.titles : reading.titles.filter(title => told[keyOf(title)] !== hashOf(title));
		const found = await matchTitles(plugin, titles, progress);
		const [failed] = found.failed;
		if (failed) throw failed.error;
		if (progress.isCancelled()) return null;
		for (const [key, match] of found.matches) {
			const { type, title } = match;
			const known = noteOf(plugin, match);
			if (previewImport(known ? plugin.library.notes.frontmatter(known) : null, type, title, false).kind === 'same') found.matches.delete(key);
		}
		const settle = async () => {
			// Everything has just been read: what is gone is forgotten
			const known = isSame ? { ...told } : {};
			for (const title of reading.titles) known[keyOf(title)] = hashOf(title);
			await this.save(service, { date: today, since: reading.newest, choices, known });
		};
		if (found.matches.size === 0) {
			await settle();
			return null;
		}
		await this.save(service, { date: today, since: before?.since ?? 0, choices: before?.choices ?? '', known: told });
		const names = Array.from(found.matches.values(), match => noteOf(plugin, match)?.title ?? nameOf(match.title));
		return { service, found, names, settle };
	}

	// A service that does not answer does not stop the others. It is asked again an hour later.
	async check(isAsked: boolean, progress: Progress): Promise<{ news: News[]; errors: unknown[] }> {
		const news: News[] = [];
		const errors: unknown[] = [];
		if (this.running) return { news, errors };
		this.running = true;
		try {
			for (const service of SERVICE_NAMES.filter(name => this.plugin.accounts.uses(name))) {
				if (progress.isCancelled()) break;
				try {
					const item = await this.look(service, progress, isAsked);
					if (item) news.push(item);
				} catch (error) {
					errors.push(error);
				}
			}
		} finally {
			this.running = false;
		}
		return { news, errors };
	}
}
