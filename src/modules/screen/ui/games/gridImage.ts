import type { Media } from '../../domain/media';
import type { Look } from '../../domain/pictures';
import type { Palette } from '../../../../core/theme/theme';
import { formatRating } from '../../i18n';
import { Painter, WIDTH } from '../painter';

const TOP = 130;
const BOTTOM = 76;
const EDGE = 40;

const factsOf = ({ year, rating }: Media) => [year, rating === null ? '' : formatRating(rating)].filter(Boolean).join(' · ');

export function drawGrid(canvas: HTMLCanvasElement, name: string, size: number, titles: (Media | null)[], posters: Map<string, ImageBitmap | null>, palette: Palette | null, look: Look<'grid'>): void {
	const { layout, style } = look;
	const isMosaic = layout === 'mosaic';
	const isFirst = layout === 'first';
	const margin = isMosaic ? 0 : EDGE;
	const gap = isMosaic ? 0 : style === 'paper' ? 22 : 14;
	// Without the first one, a grid of 3 × 3 is two rows of 4: never a hole
	const columns = isFirst ? size + 1 : size;
	const rows = isFirst ? size - 1 : size;
	const width = (WIDTH - 2 * margin - gap * (columns - 1)) / columns;
	const height = width * 1.5;
	// Smaller words under smaller posters
	const letters = size > 3 ? 22 : 28;
	const words = layout === 'titles' ? letters * 2 + 36 : 0;
	const top = name ? TOP : margin;
	const large = isFirst ? 460 : 0;
	const start = top + (isFirst ? large * 1.5 + gap * 2 : 0);
	const paint = Painter.on(canvas, Math.round(start + rows * (height + words) + (rows - 1) * gap + BOTTOM), look, palette, titles.map(media => media && posters.get(media.path)).find(Boolean));
	if (!paint) return;
	if (name) paint.text(name, EDGE, 88, { size: 56, weight: 800, width: WIDTH - 2 * EDGE });
	const draw = (media: Media | null, x: number, y: number, wide: number) => paint.poster(media && posters.get(media.path), media?.title ?? '', x, y, wide, wide * 1.5, isMosaic ? { radius: 0, isFramed: false } : {});

	const [first = null, ...others] = titles;
	if (isFirst) {
		draw(first, EDGE, top, large);
		if (first) {
			const x = EDGE + large + 44;
			const room = WIDTH - EDGE - x;
			paint.rank(1, x, top + large * 0.75 - 190, 84);
			paint.text(first.title, x, top + large * 0.75 - 26, { size: 56, weight: 800, width: room });
			paint.text(factsOf(first), x, top + large * 0.75 + 32, { size: 36, color: paint.colors.muted, width: room });
			if (first.directors[0]) paint.text(first.directors[0], x, top + large * 0.75 + 84, { size: 32, color: paint.colors.muted, width: room });
		}
	}
	(isFirst ? others : titles).forEach((media, i) => {
		const x = margin + (i % columns) * (width + gap);
		const y = start + Math.floor(i / columns) * (height + words + gap);
		draw(media, x, y, width);
		if (!media) return;
		if (layout === 'ranked') paint.rank(i + 1, x + width * 0.04, y + width * 0.04, Math.max(48, width * 0.22));
		if (!words) return;
		paint.text(media.title, x + width / 2, y + height + letters + 12, { size: letters, weight: 600, width, align: 'center' });
		paint.text(factsOf(media), x + width / 2, y + height + letters * 2 + 20, { size: letters - 2, color: paint.colors.muted, width, align: 'center' });
	});
	paint.footer(EDGE);
}
