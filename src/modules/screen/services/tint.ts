import { tintOf } from '../domain/tint';

const WIDTH = 24;
const HEIGHT = 36;
const MAX_KEPT = 300;
const known = new Map<string, string | null>();

// The key is the link of the poster: another poster has another colour
export async function posterTint(key: string, load: () => Promise<ImageBitmap | null>): Promise<string | null> {
	const found = known.get(key);
	if (found !== undefined) return found;
	const image = await load();
	// Offline: it can work the next time
	if (!image) return null;
	try {
		const canvas = createEl('canvas');
		canvas.width = WIDTH;
		canvas.height = HEIGHT;
		const context = canvas.getContext('2d', { willReadFrequently: true });
		if (!context) return null;
		context.drawImage(image, 0, 0, WIDTH, HEIGHT);
		const tint = tintOf(context.getImageData(0, 0, WIDTH, HEIGHT).data);
		if (known.size >= MAX_KEPT) known.clear();
		known.set(key, tint);
		return tint;
	} finally {
		image.close();
	}
}
