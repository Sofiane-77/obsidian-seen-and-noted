import { normalizePath, requestUrl, TFile, type App } from 'obsidian';
import { mediaKey, type Media } from './domain/media';
import { imageExtension, isImage, isRemote, localPosterPath, posterFileName, posterUrl } from './domain/poster';
import type { Library } from './library';
import { t } from './i18n';
import type { SeenAndNotedSettings } from './settings';
import { UserError } from './userError';

const MAX_WIDTH = 1000;
// A photo of a phone is made smaller. The formats that the pictures cannot use become a .jpg
async function toPoster(data: ArrayBuffer): Promise<{ data: ArrayBuffer; extension: string }> {
	const image = await createImageBitmap(new Blob([data])).catch(() => null);
	if (!image) throw new UserError(t('ownPosterUnreadable'));
	try {
		if (isImage(data) && image.width <= MAX_WIDTH) return { data, extension: imageExtension(data) };
		const scale = Math.min(1, MAX_WIDTH / image.width);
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
	constructor(private readonly app: App, private readonly library: Library, private readonly settings: () => SeenAndNotedSettings) {}

	folder(): string {
		const { folder, posterFolder } = this.settings();
		return normalizePath(posterFolder || `${folder || ''}/Posters`);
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
		if (isRemote(media.poster)) return posterUrl(media.poster, size);

		const path = localPosterPath(media.poster);
		const local = this.app.metadataCache.getFirstLinkpathDest(path, media.path);
		return local ? this.app.vault.getResourcePath(local) : null;
	}

	// For a drawing: the file itself, since pictures of other sites cannot be exported
	async bitmap(media: Media, size: 'w185' | 'w500' = 'w500'): Promise<ImageBitmap | null> {
		try {
			const copy = this.copyPath(media);
			const file = (copy && this.app.vault.getAbstractFileByPath(copy))
				|| (media.poster && !isRemote(media.poster) ? this.app.metadataCache.getFirstLinkpathDest(localPosterPath(media.poster), media.path) : null);
			let data: ArrayBuffer | null = null;
			if (file instanceof TFile) data = await this.app.vault.readBinary(file);
			else if (isRemote(media.poster)) data = (await requestUrl({ url: posterUrl(media.poster, size), throw: false })).arrayBuffer;
			return data && isImage(data) ? await createImageBitmap(new Blob([data])) : null;
		} catch {
			// Offline: the title is written instead
			return null;
		}
	}

	// The poster of a title that has no note
	async remoteBitmap(url: string): Promise<ImageBitmap | null> {
		try {
			const { arrayBuffer: data } = await requestUrl({ url, throw: false });
			return isImage(data) ? await createImageBitmap(new Blob([data])) : null;
		} catch {
			return null;
		}
	}

	// An image of the user, next to the other posters. Returns its path.
	async saveOwn(media: Pick<Media, 'type' | 'tmdbId'>, data: ArrayBuffer): Promise<string> {
		const { data: saved, extension } = await toPoster(data);
		const folder = this.folder();
		await this.library.ensureFolder(folder);
		const name = `${folder}/${media.tmdbId === null ? 'poster' : mediaKey(media.type, media.tmdbId)}-own`;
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
		const response = await requestUrl({ url: posterUrl(media.poster, 'w500'), throw: false });
		if (response.status !== 200 || !isImage(response.arrayBuffer)) {
			throw new Error(`Poster not available (${response.status})`);
		}
		await this.library.ensureFolder(this.folder());
		await this.app.vault.createBinary(path, response.arrayBuffer);
	}
}
