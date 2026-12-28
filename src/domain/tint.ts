const BINS = 24;
const MIN_SHARE = 0.06;

// The colour people would name when they see the poster, from its pixels (red, green, blue, alpha).
// Always of the same lightness: a text on a light touch of it stays readable. null: a poster without colour.
export function tintOf(pixels: ArrayLike<number>): string | null {
	const weights = Array.from({ length: BINS }, () => ({ weight: 0, hue: 0, saturation: 0, count: 0 }));
	const total = pixels.length / 4;
	for (let i = 0; i + 3 < pixels.length; i += 4) {
		const [red, green, blue] = [(pixels[i] ?? 0) / 255, (pixels[i + 1] ?? 0) / 255, (pixels[i + 2] ?? 0) / 255];
		const max = Math.max(red, green, blue);
		const min = Math.min(red, green, blue);
		const range = max - min;
		const lightness = (max + min) / 2;
		const saturation = range === 0 ? 0 : range / (1 - Math.abs(2 * lightness - 1));
		// Black, white and grey have a hue too, which nobody sees
		if (saturation < 0.25 || lightness < 0.12 || lightness > 0.92) continue;
		const turn = max === red ? ((green - blue) / range + 6) % 6 : max === green ? (blue - red) / range + 2 : (red - green) / range + 4;
		const hue = turn * 60;
		const bin = weights[Math.floor(hue / (360 / BINS)) % BINS];
		if (!bin) continue;
		bin.weight += range;
		bin.hue += hue * range;
		bin.saturation += saturation * range;
		bin.count++;
	}
	const best = weights.reduce((a, b) => b.weight > a.weight ? b : a);
	if (total === 0 || best.count / total < MIN_SHARE) return null;
	return `hsl(${Math.round(best.hue / best.weight)} ${Math.round(Math.min(0.75, best.saturation / best.weight) * 100)}% 50%)`;
}
