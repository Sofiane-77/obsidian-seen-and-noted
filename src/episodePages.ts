import { normalizePath, stringifyYaml, TFile, type App } from 'obsidian';
import { pageBody, pageKey, pageName, pageProperties, parsePage } from './domain/episodePages';
import type { Episode } from './domain/episodes';
import { sanitizeFileName } from './domain/filename';
import type { Media } from './domain/media';
import { t } from './i18n';
import type { Library } from './library';
import type { SeenAndNotedSettings } from './settings';

export class EpisodePages {
	// Obsidian reads a new note a little later: two quick clicks must not make two notes
	private readonly recent = new Map<string, Promise<TFile>>();

	constructor(private readonly app: App, private readonly library: Library, private readonly settings: () => SeenAndNotedSettings) {}

	// Every note of an episode of this show, wherever it is
	all(show: number): Map<string, TFile> {
		const pages = new Map<string, TFile>();
		for (const file of this.app.vault.getMarkdownFiles()) {
			const id = parsePage(this.library.raw(file));
			if (id?.show === show) pages.set(pageKey(id), file);
		}
		return pages;
	}

	async open(media: Media, episode: Episode): Promise<void> {
		await this.app.workspace.getLeaf('tab').openFile(await this.get(media, episode));
	}

	// The note of the episode, made if there is none
	async get(media: Media, episode: Episode): Promise<TFile> {
		const show = media.tmdbId ?? 0;
		const key = pageKey({ show, season: episode.season, number: episode.number });
		const known = this.all(show).get(key);
		if (known) return known;
		const recent = await this.recent.get(key)?.catch(() => null);
		if (recent && this.app.vault.getAbstractFileByPath(recent.path) === recent) return recent;
		const creation = this.create(media, show, episode);
		this.recent.set(key, creation);
		return creation;
	}

	private async create(media: Media, show: number, episode: Episode): Promise<TFile> {
		const { vault, fileManager } = this.app;
		const root = normalizePath(`${this.settings().folder || '/'}/${t('episodeFolder')}`);
		const folder = `${root}/${sanitizeFileName(media.title, 100)}`;
		await this.library.ensureFolder(root);
		await this.library.ensureFolder(folder);
		const name = pageName(media.title, episode);
		let path = `${folder}/${name}.md`;
		// Two shows can share a name
		for (let i = 0; await vault.adapter.exists(path); i++) path = `${folder}/${name} (${i === 0 ? `TMDB-TV${show}` : i + 1}).md`;
		const note = this.library.file(media);
		const link = note ? fileManager.generateMarkdownLink(note, path, '', media.title.replace(/[[\]|]/g, '')) : media.title;
		return vault.create(path, `---\n${stringifyYaml(pageProperties(show, link, episode)).trimEnd()}\n---\n${pageBody(episode)}`);
	}
}
