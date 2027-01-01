import { normalizePath, TFile, TFolder, type App, type RequestUrlParam } from 'obsidian';
import { mediaKey, type Media } from '../domain/media';
import { bannerFileName, imageExtension, isCopy, isImage, isRemote, localPosterPath, pictureFolders, pictureKind, posterFileName, posterUrl } from '../domain/poster';
import type { Library } from '../library';
import { t } from '../i18n';
import type { SeenAndNotedSettings } from '../settings';
import { UserError } from '../../../core/userError';

const MAX_WIDTH = { poster: 1000, banner: 1920 };
// A photo of a phone is made smaller. The formats that the pictures cannot use become a .jpg
async function toPicture(data: ArrayBuffer, maxWidth: number): Promise<{ data: ArrayBuffer; extension: string }> {
	const image = await createImageBitmap(new Blob([data])).catch(() => null);
	if (!image) throw new UserError(t('ownPosterUnreadable'));
	try {
		if (isImage(data) && image.width <= maxWidth) return { data, extension: imageExtension(data) };
		const scale = Math.min(1, maxWidth / image.width);
		const canvas = createEl('canvas');
		canvas.width = Math.round(image.width * scale);
		canvas.height = Math.round(image.height * scale);
		const context = canvas.getContext('2d');
		if (!context) throw new UserError(t('ownPosterUnreadable'));
		// Transparent parts would be black
		context.fillStyle = '#ffffff';
		context.fillRect(0, 0, canvas.width, canvas.height);
		context.drawImage(image, 0, 0, canvas.width, canvas.height);
		const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.9));
		if (!blob) throw new UserError(t('ownPosterUnreadable'));
		return { data: await blob.arrayBuffer(), extension: 'jpg' };
	} finally {
		image.close();
	}
}

// Local copies are found by their name, so the notes keep their original link
export class Posters {
	constructor(private readonly app: App, private readonly library: Library, private readonly settings: () => SeenAndNotedSettings, private readonly request: (request: RequestUrlParam) => Promise<{ status: number; arrayBuffer: ArrayBuffer }>) {}

	folder(): string {
		return normalizePath(pictureFolders(this.settings()).posters);
	}

	bannerFolder(): string {
		return normalizePath(pictureFolders(this.settings()).banners);
	}

	private bannerPath(media: Media): string | null {
		const name = bannerFileName(media);
		return name && normalizePath(`${this.bannerFolder()}/${name}`);
	}

	private copyPath(media: Media): string | null {
		const name = posterFileName(media);
		return name && normalizePath(`${this.folder()}/${name}`);
	}

	source(media: Media, size: 'w185' | 'w342' | 'w500'): string | null {
		const copy = this.copyPath(media);
		const file = copy && this.app.vault.getAbstractFileByPath(copy);
		if (file instanceof TFile) return this.app.vault.getResourcePath(file);
		if (!media.poster) return null;
		return isRemote(media.poster) ? posterUrl(media.poster, size) : this.local(media.poster, media);
	}

	private local(picture: string, media: Media): string | null {
		const file = this.app.metadataCache.getFirstLinkpathDest(localPosterPath(picture), media.path);
		return file ? this.app.vault.getResourcePath(file) : null;
	}

	// The one of the user or a copy in the vault. Null: the one of TMDB has to be asked for
	banner(media: Media, size: 'w780' | 'w1280'): string | null {
		const copy = this.bannerPath(media);
		const file = copy && this.app.vault.getAbstractFileByPath(copy);
		if (file instanceof TFile) return this.app.vault.getResourcePath(file);
		if (!media.banner) return null;
		return isRemote(media.banner) ? posterUrl(media.banner, size) : this.local(media.banner, media);
	}

	// For a drawing: the file itself, since pictures of other sites cannot be exported
	async bitmap(media: Media, size: 'w185' | 'w500' = 'w500'): Promise<ImageBitmap | null> {
		try {
			const copy = this.copyPath(media);
			const file = (copy && this.app.vault.getAbstractFileByPath(copy))
				|| (media.poster && !isRemote(media.poster) ? this.app.metadataCache.getFirstLinkpathDest(localPosterPath(media.poster), media.path) : null);
			let data: ArrayBuffer | null = null;
			if (file instanceof TFile) data = await this.app.vault.readBinary(file);
			else if (isRemote(media.poster)) data = (await this.request({ url: posterUrl(media.poster, size), throw: false })).arrayBuffer;
			return data && isImage(data) ? await createImageBitmap(new Blob([data])) : null;
		} catch {
			// Offline: the title is written instead
			return null;
		}
	}

	// The poster of a title that has no note
	async remoteBitmap(url: string): Promise<ImageBitmap | null> {
		try {
			const { arrayBuffer: data } = await this.request({ url, throw: false });
			return isImage(data) ? await createImageBitmap(new Blob([data])) : null;
		} catch {
			return null;
		}
	}

	// An image of the user, next to the other ones. Returns its path.
	async saveOwn(media: Pick<Media, 'type' | 'tmdbId'>, data: ArrayBuffer, kind: 'poster' | 'banner' = 'poster'): Promise<string> {
		const { data: saved, extension } = await toPicture(data, MAX_WIDTH[kind]);
		const folder = kind === 'banner' ? this.bannerFolder() : this.folder();
		await this.library.notes.ensureFolder(folder);
		const name = `${folder}/${media.tmdbId === null ? kind : mediaKey(media.type, media.tmdbId)}${media.tmdbId !== null && kind === 'banner' ? '-banner' : ''}-own`;
		let path = normalizePath(`${name}.${extension}`);
		for (let i = 2; await this.app.vault.adapter.exists(path); i++) path = normalizePath(`${name}-${i}.${extension}`);
		await this.app.vault.createBinary(path, saved);
		return path;
	}

	isMissing(media: Media): boolean {
		const path = this.copyPath(media);
		return path !== null && !this.app.vault.getAbstractFileByPath(path);
	}

	async download(media: Media): Promise<void> {
		const path = this.copyPath(media);
		if (!path || !this.isMissing(media)) return;
		await this.save(posterUrl(media.poster, 'w500'), this.folder(), path);
	}

	isBannerMissing(media: Media): boolean {
		const path = this.bannerPath(media);
		return path !== null && !this.app.vault.getAbstractFileByPath(path);
	}

	// "usual" is the picture of TMDB, for a title whose banner was not chosen
	async downloadBanner(media: Media, usual: string): Promise<void> {
		const path = this.bannerPath(media);
		if (path && this.isBannerMissing(media)) await this.save(posterUrl(media.banner || usual, 'w1280'), this.bannerFolder(), path);
	}

	// The copies of the pictures that were left. What another note shows stays.
	async tidy(media: Media, kind: 'poster' | 'banner'): Promise<void> {
		const { vault, metadataCache, fileManager } = this.app;
		const kept = kind === 'banner' ? this.bannerPath(media) : this.copyPath(media);
		const folder = vault.getAbstractFileByPath(kind === 'banner' ? this.bannerFolder() : this.folder());
		if (!(folder instanceof TFolder)) return;
		const isUsed = ({ path, name }: TFile) => Object.values(metadataCache.resolvedLinks).some(links => path in links)
			|| this.library.all().some(({ poster, banner }) => [poster, banner].some(picture => !isRemote(picture) && picture.includes(name)));
		for (const file of folder.children.slice()) {
			if (file instanceof TFile && file.path !== kept && isCopy(file.name, media, kind) && !isUsed(file)) await fileManager.trashFile(file);
		}
	}

	// What Seen & Noted saved in a folder, of one kind only: posters and banners can share it
	saved(folder: string, kind: 'poster' | 'banner'): TFile[] {
		const found = this.app.vault.getAbstractFileByPath(folder);
		if (!(found instanceof TFolder)) return [];
		return found.children.filter((file): file is TFile => file instanceof TFile && pictureKind(file.name) === kind);
	}

	// A name already taken stays where it is
	async move(file: TFile, folder: string): Promise<boolean> {
		await this.library.notes.ensureFolder(folder);
		const path = normalizePath(`${folder}/${file.name}`);
		if (await this.app.vault.adapter.exists(path)) return false;
		const { metadataCache, vault, fileManager } = this.app;
		const old = file.path;
		const shows = (picture: string, media: Media) => picture !== '' && !isRemote(picture) && metadataCache.getFirstLinkpathDest(localPosterPath(picture), media.path)?.path === old;
		const titles = this.library.all().map(media => ({ media, poster: shows(media.poster, media), banner: shows(media.banner, media) })).filter(({ poster, banner }) => poster || banner);
		const isLinkedElsewhere = Object.entries(metadataCache.resolvedLinks).some(([note, links]) => old in links && !titles.some(({ media }) => media.path === note));
		// Obsidian can ask before it updates links: only for the ones that are not in the properties of a title
		await (isLinkedElsewhere ? fileManager.renameFile(file, path) : vault.rename(file, path));
		for (const { media, poster, banner } of titles) {
			await this.library.notes.update(media, { ...(poster ? { Poster: `[[${path}]]` } : {}), ...(banner ? { banner: `[[${path}]]` } : {}) });
		}
		return true;
	}

	private async save(url: string, folder: string, path: string): Promise<void> {
		const response = await this.request({ url, throw: false });
		if (response.status !== 200 || !isImage(response.arrayBuffer)) throw new Error(`Picture not available (${response.status})`);
		await this.library.notes.ensureFolder(folder);
		await this.app.vault.createBinary(path, response.arrayBuffer);
	}
}
