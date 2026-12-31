import { FuzzySuggestModal, type Editor } from 'obsidian';
import type { Episode } from '../domain/episodes';
import type { Media } from '../domain/media';
import { t } from '../i18n';
import type SeenAndNotedPlugin from '../main';
import { UserError } from '../userError';

const code = ({ season, number }: Episode) => `S${season}E${number}`;

class EpisodePicker extends FuzzySuggestModal<Episode> {
	constructor(plugin: SeenAndNotedPlugin, private readonly episodes: Episode[], private readonly onPick: (episode: Episode) => void) {
		super(plugin.app);
		this.setPlaceholder(t('pickEpisode'));
	}

	getItems(): Episode[] {
		return this.episodes;
	}

	getItemText(episode: Episode): string {
		return `${code(episode)} ${episode.name}`;
	}

	onChooseItem(episode: Episode): void {
		this.onPick(episode);
	}
}

// A show, then one of its episodes: the link goes where the user is writing
export class EpisodeLinkModal extends FuzzySuggestModal<Media> {
	constructor(private readonly plugin: SeenAndNotedPlugin, private readonly editor: Editor, private readonly sourcePath: string) {
		super(plugin.app);
		this.setPlaceholder(t('pickShow'));
		this.emptyStateText = t('noShow');
	}

	getItems(): Media[] {
		return this.plugin.library.all().filter(({ type, tmdbId }) => type === 'Series' && tmdbId !== null).sort((a, b) => a.title.localeCompare(b.title));
	}

	getItemText({ title, year }: Media): string {
		return year ? `${title} (${year})` : title;
	}

	onChooseItem(media: Media): void {
		const { plugin, editor, sourcePath } = this;
		void plugin.run(async () => {
			const id = media.tmdbId ?? 0;
			const details = await plugin.tmdb.details('Series', id, false, true);
			const seasons = (details.seasons ?? []).filter(season => (season.episode_count ?? 0) > 0).sort((a, b) => (a.season_number || Infinity) - (b.season_number || Infinity));
			const episodes = (await Promise.all(seasons.map(season => plugin.tmdb.season(id, season.season_number)))).flat();
			if (episodes.length === 0) throw new UserError(t('noEpisode'));
			new EpisodePicker(plugin, episodes, episode => void plugin.run(async () => {
				const file = await plugin.episodePages.get(media, episode);
				editor.replaceSelection(plugin.app.fileManager.generateMarkdownLink(file, sourcePath));
			})).open();
		});
	}
}
