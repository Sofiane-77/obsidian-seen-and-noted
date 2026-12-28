import { mediaKey, type Media } from './media';

const TMDB_IMAGE = /^https:\/\/image\.tmdb\.org\/t\/p\/[^/]+\/([\w-]+)\.(jpg|jpeg|png|webp|svg)$/i;

export function posterUrl(poster: string, size: 'w185' | 'w342' | 'w500' | 'original'): string {
	const match = TMDB_IMAGE.exec(poster);
	return match ? `https://image.tmdb.org/t/p/${size}/${match[1]}.${match[2]}` : poster;
}

// The TMDB image name is part of the file name, so changing the poster never shows the old file
export function posterFileName(media: Pick<Media, 'type' | 'tmdbId' | 'poster'>): string | null {
	const match = TMDB_IMAGE.exec(media.poster);
	if (!match || media.tmdbId === null || match[2]?.toLowerCase() === 'svg') return null;
	return `${mediaKey(media.type, media.tmdbId)}-${match[1]}.${match[2]}`;
}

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
