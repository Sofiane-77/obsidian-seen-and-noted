import { normalizePath, stringifyYaml, TFile, type App } from 'obsidian';
import { pageBody, pageKey, pageName, pageProperties, parsePage, seasonPageName, seasonPageProperties, type SeasonInfo } from '../domain/episodePages';
import type { Episode } from '../domain/episodes';
import { sanitizeFileName } from '../domain/filename';
import type { Media } from '../domain/media';
import type { Frontmatter } from '../domain/frontmatter';
import { t } from '../i18n';
import type { Library } from '../library';
import type { SeenAndNotedSettings } from '../settings';

export class EpisodePages {
	// Obsidian reads a new note a little later: two quick clicks must not make two notes
	private readonly recent = new Map<string, Promise<TFile>>();

	constructor(private readonly app: App, private readonly library: Library, private readonly settings: () => SeenAndNotedSettings) {}

	// Every note of an episode or of a season of this show, wherever it is
	all(show: number): Map<string, TFile> {
		const pages = new Map<string, TFile>();
		for (const file of this.app.vault.getMarkdownFiles()) {
			const id = parsePage(this.library.notes.raw(file));
			if (id?.show === show) pages.set(pageKey(id), file);
		}
		return pages;
	}

	async openSeason(media: Media, info: SeasonInfo): Promise<void> {
		const show = media.tmdbId ?? 0;
		const file = await this.find(pageKey({ show, season: info.season, number: null }), show, () => this.create(media, show, seasonPageName(media.title, info.season), link => seasonPageProperties(show, link, info), ''));
		await this.app.workspace.getLeaf('tab').openFile(file);
	}

	async open(media: Media, episode: Episode): Promise<void> {
		await this.app.workspace.getLeaf('tab').openFile(await this.get(media, episode));
	}

	// The note of the episode, made if there is none
	async get(media: Media, episode: Episode): Promise<TFile> {
		const show = media.tmdbId ?? 0;
		return this.find(pageKey({ show, season: episode.season, number: episode.number }), show, () => this.create(media, show, pageName(media.title, episode), link => pageProperties(show, link, episode), pageBody(episode)));
	}

	private async find(key: string, show: number, create: () => Promise<TFile>): Promise<TFile> {
		const known = this.all(show).get(key);
		if (known) return known;
		const recent = await this.recent.get(key)?.catch(() => null);
		if (recent && this.app.vault.getAbstractFileByPath(recent.path) === recent) return recent;
		const creation = create();
		this.recent.set(key, creation);
		return creation;
	}

	private async create(media: Media, show: number, name: string, properties: (link: string) => Frontmatter, body: string): Promise<TFile> {
		const { vault, fileManager } = this.app;
		const root = normalizePath(`${this.settings().folder || '/'}/${t('episodeFolder')}`);
		const folder = `${root}/${sanitizeFileName(media.title, 100)}`;
		await this.library.notes.ensureFolder(root);
		await this.library.notes.ensureFolder(folder);
		let path = `${folder}/${name}.md`;
		// Two shows can share a name
		for (let i = 0; await vault.adapter.exists(path); i++) path = `${folder}/${name} (${i === 0 ? `TMDB-TV${show}` : i + 1}).md`;
		const note = this.library.notes.file(media);
		const link = note ? fileManager.generateMarkdownLink(note, path, '', media.title.replace(/[[\]|]/g, '')) : media.title;
		return vault.create(path, `---\n${stringifyYaml(properties(link)).trimEnd()}\n---\n${body}`);
	}
}
