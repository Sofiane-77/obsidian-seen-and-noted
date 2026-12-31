import { mediaKey, type Media } from './media';

const TMDB_IMAGE = /^https:\/\/image\.tmdb\.org\/t\/p\/[^/]+\/([\w-]+)\.(jpg|jpeg|png|webp|svg)$/i;

// Shown while there is no TMDB key: the picture of TMDB takes its place as soon as there is one
export const isStandIn = (picture: string) => picture.startsWith('https://images.metahub.space/');

// A picture of TMDB is known by its name only, another one by its whole address
export const pictureUrl = (path: string, size: string) => path.startsWith('https://') ? posterUrl(path, 'w500') : `https://image.tmdb.org/t/p/${size}${path}`;

export function posterUrl(poster: string, size: 'w185' | 'w342' | 'w500' | 'w780' | 'w1280' | 'original'): string {
	const match = TMDB_IMAGE.exec(poster);
	return match ? `https://image.tmdb.org/t/p/${size}/${match[1]}.${match[2]}` : poster;
}

// The TMDB image name is part of the file name, so changing the poster never shows the old file
export function posterFileName(media: Pick<Media, 'type' | 'tmdbId' | 'poster'>): string | null {
	const match = TMDB_IMAGE.exec(media.poster);
	if (!match || media.tmdbId === null || match[2]?.toLowerCase() === 'svg') return null;
	return `${mediaKey(media.type, media.tmdbId)}-${match[1]}.${match[2]}`;
}

// Shared: the folder that was chosen for one is the one of both. The posters win if both were.
export function pictureFolders({ folder, posterFolder, bannerFolder, isSharedFolder }: { folder: string; posterFolder: string; bannerFolder: string; isSharedFolder: boolean }): { posters: string; banners: string } {
	const posters = posterFolder || (isSharedFolder && bannerFolder) || `${folder}/Posters`;
	return { posters, banners: isSharedFolder ? posters : bannerFolder || `${folder}/Banners` };
}

// The picture of TMDB is not written in the note: its copy has a name without the one of the image
export function bannerFileName({ type, tmdbId, banner }: Pick<Media, 'type' | 'tmdbId' | 'banner'>): string | null {
	if (tmdbId === null) return null;
	if (!banner) return `${mediaKey(type, tmdbId)}-banner.jpg`;
	const match = TMDB_IMAGE.exec(banner);
	return match && match[2]?.toLowerCase() !== 'svg' ? `${mediaKey(type, tmdbId)}-banner-${match[1]}.${match[2]}` : null;
}

// A copy of an image of TMDB, made by Seen & Noted. The ones of the user end with "own"
export function isCopy(name: string, media: Pick<Media, 'type' | 'tmdbId'>, kind: 'poster' | 'banner'): boolean {
	const start = media.tmdbId === null ? '' : `${mediaKey(media.type, media.tmdbId)}-`;
	if (!start || !name.startsWith(start)) return false;
	const rest = name.slice(start.length);
	return kind === 'banner' ? rest === 'banner.jpg' || /^banner-\w{20,}\.\w+$/.test(rest) : /^\w{20,}\.\w+$/.test(rest);
}

// A picture put in the vault by Seen & Noted: a copy or an image of the user. Any other file of the folder is null.
export function pictureKind(name: string): 'poster' | 'banner' | null {
	const [, banner, usual] = /^(?:(?:movie|tv)-\d+-(?:(banner-)?(?:\w{20,}|own(?:-\d+)?)|(banner))|(?:poster|(banner))-own(?:-\d+)?)\.(?:jpe?g|png|webp)$/i.exec(name)?.map(part => part ?? '') ?? [];
	if (banner === undefined) return null;
	return banner || usual || name.startsWith('banner-own') ? 'banner' : 'poster';
}

export const isTmdbImage = (picture: string) => TMDB_IMAGE.test(picture);

export function isRemote(poster: string): boolean {
	return /^https?:\/\//i.test(poster);
}

// "[[Images/x.jpg|200]]" or "Images/x.jpg"
export function localPosterPath(poster: string): string {
	return poster.replace(/^!?\[\[|\]\]$/g, '').split('|')[0]?.trim() ?? '';
}

export function imageExtension(data: ArrayBuffer): 'jpg' | 'png' | 'webp' {
	const [first] = new Uint8Array(data.slice(0, 1));
	return first === 0xff ? 'jpg' : first === 0x89 ? 'png' : 'webp';
}

// A proxy or an error page can answer 200 with something that is not an image
export function isImage(data: ArrayBuffer): boolean {
	const bytes = new Uint8Array(data.slice(0, 12));
	const starts = (signature: number[], offset = 0) => signature.every((byte, i) => bytes[offset + i] === byte);
	return starts([0xff, 0xd8, 0xff]) || starts([0x89, 0x50, 0x4e, 0x47]) ||
		(starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8));
}
