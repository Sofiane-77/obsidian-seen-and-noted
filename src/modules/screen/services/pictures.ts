import { readKept } from '../domain/keptDetails';
import { pictureUrl } from '../domain/poster';
import { Notice } from 'obsidian';
import { type Media } from '../domain/media';
import { toText } from '../domain/frontmatter';
import type { PictureMove } from '../ui/movePicturesModal';
import { t } from '../i18n';
import { type UndoEntry } from './noteStore';
import { runPool } from '../../../core/pool';
import { TmdbError } from '../providers/tmdb';
import type { ScreenModule } from '../module';

// The posters and the banners: choosing one, saving it in the vault, moving them
export class Pictures {
	constructor(private readonly plugin: ScreenModule) {}

	setPoster(media: Media, path: string): Promise<void> {
		return this.setPicture(media, 'poster', pictureUrl(path, 'original'));
	}

	async setOwnPoster(media: Media, data: ArrayBuffer): Promise<void> {
		await this.setPicture(media, 'poster', `[[${await this.plugin.posters.saveOwn(media, data)}]]`);
	}

	// Without a path, the picture of TMDB comes back
	setBanner(media: Media, path: string | null): Promise<void> {
		return this.setPicture(media, 'banner', path ? pictureUrl(path, 'original') : '');
	}

	async setOwnBanner(media: Media, data: ArrayBuffer): Promise<void> {
		await this.setPicture(media, 'banner', `[[${await this.plugin.posters.saveOwn(media, data, 'banner')}]]`);
	}

	async setBannerPosition(media: Media, position: number): Promise<void> {
		await this.plugin.titles.edit(media, t('change.bannerPosition'), { banner_position: position }, { isQuiet: true });
	}

	private async setPicture(media: Media, kind: 'poster' | 'banner', picture: string): Promise<void> {
		const name = kind === 'poster' ? 'Poster' : 'banner';
		// The position was chosen for the picture before
		const changes = kind === 'poster' ? { Poster: picture } : { banner: picture || undefined, banner_position: undefined };
		await this.plugin.titles.edit(media, t(`change.${kind}`), changes, {
			onUndo: before => { if (name in before) void this.settle(media, kind, toText(before[name])); },
		});
		await this.settle(media, kind, picture);
	}

	// The last picture chosen for each title: trying several quickly leaves only the copy of this.plugin one
	private readonly chosen = new Map<string, string>();

	private async settle(media: Media, kind: 'poster' | 'banner', picture: string): Promise<void> {
		const key = `${kind}|${media.path}`;
		this.chosen.set(key, picture);
		if (kind === 'banner') await this.keepBanner({ ...media, banner: picture });
		else if (this.plugin.settings.offlinePosters) await this.plugin.posters.download({ ...media, poster: picture }).catch(error => console.warn('Seen & Noted: poster not saved', error));
		await this.plugin.posters.tidy({ ...media, [kind]: this.chosen.get(key) ?? picture }, kind).catch(error => console.warn('Seen & Noted: old pictures not removed', error));
	}

	// A picture that came back with the history
	async settlePictures({ path, before }: UndoEntry): Promise<void> {
		const known = this.plugin.library.properties().read(before);
		const media = this.plugin.library.at(path);
		if (!media) return;
		if ('Poster' in known) await this.settle(media, 'poster', toText(known['Poster']));
		if ('banner' in known) await this.settle(media, 'banner', toText(known['banner']));
	}

	// In the vault, when the user wants it. The change is saved: a missing picture must not look like a failure
	async keepBanner(media: Media): Promise<void> {
		if (!this.plugin.settings.offlineBanners || !this.plugin.shows('backdrop') || media.tmdbId === null) return;
		await this.downloadBanner(media).catch(error => console.warn('Seen & Noted: banner not saved', error));
	}

	async downloadBanner(media: Media): Promise<boolean> {
		if (!this.plugin.posters.isBannerMissing(media)) return false;
		const path = media.banner || media.tmdbId === null ? '' : await this.plugin.tmdb.details(media.type, media.tmdbId).then(details => details.backdrop_path, (error: unknown) => {
			// Gone from TMDB: its picture can still be there, at the address the note kept
			const { banner } = readKept(this.plugin.library.notes.frontmatter(media));
			if (!banner || !(error instanceof TmdbError && error.code === 'not-found')) throw error;
			return banner;
		});
		// TMDB has none for some titles
		if (!media.banner && !path) return false;
		await this.plugin.posters.downloadBanner(media, pictureUrl(path ?? '', 'original'));
		return true;
	}

	async downloadPosters(): Promise<void> {
		const items = this.plugin.library.all().filter(media => this.plugin.posters.isMissing(media));
		if (items.length === 0) {
			new Notice(t('postersReady'));
			return;
		}
		await this.plugin.bulkRunner.exclusive(async progress => {
			await this.plugin.library.notes.ensureFolder(this.plugin.posters.folder());
			let count = 0;
			const { done, failed } = await runPool(items, 4, async media => {
				try {
					await this.plugin.posters.download(media);
				} finally {
					progress.update(++count, items.length);
				}
			}, progress.isCancelled);
			this.plugin.bulkRunner.reportFailures(failed);
			new Notice(t('postersDownloaded', { count: done }));
		});
	}

	async movePictures(moves: PictureMove[]): Promise<void> {
		const files = moves.flatMap(({ files, from, to }) => files.map(file => ({ file, from, to })));
		const moved: typeof files = [];
		await this.plugin.bulkRunner.exclusive(async progress => {
			try {
				for (const [i, item] of files.entries()) {
					if (progress.isCancelled()) break;
					if (await this.plugin.posters.move(item.file, item.to)) moved.push(item);
					progress.update(i + 1, files.length);
				}
			} finally {
				this.plugin.library.invalidate();
				if (moved.length > 0) this.plugin.changes.record(t('picturesMoved', { count: moved.length }), async () => {
					let count = 0;
					for (const { file, from } of moved) if (await this.plugin.posters.move(file, from)) count++;
					this.plugin.library.invalidate();
					return count > 0;
				}, { always: true, undone: t('moveUndone') });
			}
			if (!progress.isCancelled() && moved.length < files.length) new Notice(t('picturesStayed', { count: files.length - moved.length }));
		});
	}

	async downloadBanners(): Promise<void> {
		const items = this.plugin.library.all().filter(media => this.plugin.posters.isBannerMissing(media));
		if (items.length === 0) {
			new Notice(t('bannersReady'));
			return;
		}
		await this.plugin.bulkRunner.exclusive(async progress => {
			await this.plugin.library.notes.ensureFolder(this.plugin.posters.bannerFolder());
			let count = 0;
			let saved = 0;
			const { failed } = await runPool(items, 4, async media => {
				try {
					if (await this.downloadBanner(media)) saved++;
				} finally {
					progress.update(++count, items.length);
				}
			}, progress.isCancelled);
			this.plugin.bulkRunner.reportFailures(failed);
			new Notice(saved === 0 && failed.length === 0 ? t('bannersReady') : t('bannersDownloaded', { count: saved }));
		});
	}
}
