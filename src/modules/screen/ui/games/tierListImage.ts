import type { Tier } from '../../domain/games';
import type { Media } from '../../domain/media';
import { flow, type Look } from '../../domain/pictures';
import type { Palette } from '../../../../core/theme/theme';
import { fontOf, Painter, WIDTH } from '../painter';

// The usual colours of tier lists, the same in the window. The letter tells the tier too.
const TIER_COLORS: Record<Tier, string> = { S: '#ff7f7f', A: '#ffbf7f', B: '#ffe07f', C: '#b9e08a', D: '#8fc3f0' };
const TOP = 130;
const BOTTOM = 70;
const NAME = 120;
const GAP = 8;
const MARGIN = 24;
const LETTERS = 32;
const LINE = 48;
const PER_LINE = { grid: 8, titles: 6, small: 12, text: 1 };

export function drawTierList(canvas: HTMLCanvasElement, name: string, rows: { tier: Tier; titles: Media[] }[], posters: Map<string, ImageBitmap | null>, palette: Palette | null, look: Look<'tierList'>): void {
	const { layout, style } = look;
	const isText = layout === 'text';
	// Larger posters when the titles have to be read
	const isNamed = layout === 'titles';
	const perLine = PER_LINE[layout];
	const room = WIDTH - 2 * MARGIN - NAME;
	const width = (room - GAP * (perLine + 1)) / perLine;
	const line = width * 1.5 + GAP + (isNamed ? 30 : 0);
	const ruler = isText ? canvas.getContext('2d') : null;
	if (ruler) ruler.font = fontOf(style, LETTERS);
	const lines = rows.map(({ titles }) => ruler ? flow(titles.map(({ title }) => title), room - 56, text => ruler.measureText(text).width) : []);
	const heights = rows.map(({ titles }, i) => isText ? Math.max(2, lines[i]?.length ?? 0) * LINE + 28 : Math.max(1, Math.ceil(titles.length / perLine)) * line + GAP);
	const paint = Painter.on(canvas, Math.round(TOP + heights.reduce((sum, height) => sum + height + GAP, 0) + BOTTOM), look, palette, rows.flatMap(({ titles }) => titles.map(({ path }) => posters.get(path))).find(Boolean));
	if (!paint) return;
	paint.text(name || 'Tier list', MARGIN, 86, { size: 56, weight: 800, width: WIDTH - 2 * MARGIN });
	let y = TOP;
	rows.forEach(({ tier, titles }, i) => {
		const height = heights[i] ?? line;
		paint.panel(MARGIN, y, WIDTH - 2 * MARGIN, height, 10);
		paint.box(MARGIN, y, NAME, height, [10, 0, 0, 10], TIER_COLORS[tier]);
		paint.text(tier, MARGIN + NAME / 2, y + height / 2 + 20, { size: 56, weight: 800, color: '#1b1b1b', align: 'center' });
		if (isText) {
			const words = lines[i] ?? [];
			const top = y + (height - words.length * LINE) / 2 + 35;
			words.forEach((text, j) => paint.text(text, MARGIN + NAME + 28, top + j * LINE, { size: LETTERS, width: room - 56 }));
		} else {
			titles.forEach((media, j) => {
				const x = MARGIN + NAME + GAP + (j % perLine) * (width + GAP);
				const top = y + GAP + Math.floor(j / perLine) * line;
				paint.poster(posters.get(media.path), media.title, x, top, width, width * 1.5, { radius: 6 });
				if (isNamed) paint.text(media.title, x + width / 2, top + width * 1.5 + 24, { size: 20, width, align: 'center' });
			});
		}
		y += height + GAP;
	});
	paint.footer(MARGIN);
}
