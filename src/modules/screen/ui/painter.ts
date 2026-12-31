import { FORMAT_HEIGHTS, STYLE_LOOKS, type Look, type PictureStyle } from '../domain/pictures';
import { textOn, type Palette } from '../../../core/theme/theme';
import { t } from '../i18n';

export const WIDTH = 1080;
const MARGIN = 72;
export const INNER = WIDTH - 2 * MARGIN;
const SANS = 'Inter, "Segoe UI", system-ui, -apple-system, Roboto, sans-serif';
// Not Georgia: its figures go below the line
const SERIF = 'Cambria, Palatino, "Palatino Linotype", "Noto Serif", "Times New Roman", serif';

export const fontOf = (style: PictureStyle, size: number, weight = 400) => `${weight} ${size}px ${STYLE_LOOKS[style].isSerif ? SERIF : SANS}`;

type Align = 'left' | 'center' | 'right';
interface TextStyle { size: number; color?: string; weight?: number; width?: number; align?: Align }
type Poster = ImageBitmap | null | undefined;

// A picture is drawn on a page of WIDTH by its own height, whatever the format and the style around it
export class Painter {
	readonly colors: Palette;
	private readonly style: PictureStyle;

	private constructor(private readonly context: CanvasRenderingContext2D, private readonly height: number, { style }: Look, palette: Palette | null) {
		this.style = style;
		this.colors = style === 'simple' && palette ? palette : STYLE_LOOKS[style].colors;
	}

	static on(canvas: HTMLCanvasElement, height: number, look: Look, palette: Palette | null, backdrop: Poster): Painter | null {
		const [insetX, insetY] = STYLE_LOOKS[look.style].inset ?? [0, 0];
		const wide = (WIDTH - 2 * insetX) / WIDTH;
		const wanted = FORMAT_HEIGHTS[look.format];
		canvas.width = WIDTH;
		canvas.height = wanted ?? Math.round(height * wide + 2 * insetY);
		const context = canvas.getContext('2d');
		if (!context) return null;
		const paint = new Painter(context, height, look, palette);
		paint.background(backdrop);
		const scale = Math.min(wide, (canvas.height - 2 * insetY) / height);
		context.translate((WIDTH - WIDTH * scale) / 2, (canvas.height - height * scale) / 2);
		context.scale(scale, scale);
		return paint;
	}

	private background(poster: Poster): void {
		const { context, colors, style } = this;
		const { width, height } = context.canvas;
		const { end } = STYLE_LOOKS[style];
		this.box(0, 0, width, height, 0, colors.background);
		if (end) {
			const gradient = context.createLinearGradient(0, 0, width * 0.4, height);
			gradient.addColorStop(0, colors.background);
			gradient.addColorStop(1, end);
			context.fillStyle = gradient;
			context.fillRect(0, 0, width, height);
		}
		if (style === 'cinema' && poster) this.blurred(poster);
		else if (style === 'film') {
			// The holes of a film
			for (let x = 15; x < width; x += 54) for (const y of [20, height - 54]) this.box(x, y, 28, 34, 7, '#efe3c8');
		} else if (style === 'gala') {
			context.strokeStyle = colors.accent;
			for (const [edge, line] of [[18, 4], [30, 1.5]] as const) {
				context.lineWidth = line;
				context.strokeRect(edge, edge, width - 2 * edge, height - 2 * edge);
			}
		} else if (style === 'journal') {
			for (const y of [22, height - 28]) {
				this.box(40, y, width - 80, 5, 0, colors.text);
				this.box(40, y + (y === 22 ? 9 : -5), width - 80, 1.5, 0, colors.text);
			}
		}
	}

	private blurred(poster: ImageBitmap): void {
		const { context } = this;
		const { width, height } = context.canvas;
		// The blur of canvas does not exist on iPhone: made very small, then large again
		let small = createEl('canvas');
		small.width = 16;
		small.height = Math.round(16 * height / width);
		small.getContext('2d')?.drawImage(poster, 0, 0, poster.width, poster.height, 0, 0, small.width, small.height);
		for (const factor of [3, 3]) {
			const larger = createEl('canvas');
			larger.width = small.width * factor;
			larger.height = small.height * factor;
			const target = larger.getContext('2d');
			if (target) {
				target.imageSmoothingQuality = 'high';
				target.drawImage(small, 0, 0, larger.width, larger.height);
			}
			small = larger;
		}
		context.imageSmoothingQuality = 'high';
		context.drawImage(small, 0, 0, width, height);
		// Dark enough to read on a white poster too
		this.box(0, 0, width, height, 0, 'rgba(8, 8, 14, 0.72)');
	}

	// In two lines when it is too long for one
	lines(value: string, x: number, y: number, look: TextStyle & { width: number }): void {
		const { context, style } = this;
		const size = Math.round(look.size * 0.8);
		const fits = (text: string, pixels: number) => { context.font = fontOf(style, pixels, look.weight); return context.measureText(text).width <= look.width; };
		const words = value.split(' ');
		const cuts = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')] as const);
		const [first, second] = [...cuts].reverse().find(([start]) => fits(start, size)) ?? [];
		if (fits(value, size) || first === undefined || second === undefined) return this.text(value, x, y, look);
		this.text(first, x, y - size * 0.55, { ...look, size });
		this.text(second, x, y + size * 0.55, { ...look, size });
	}

	// Shrinks, then cuts, so that a long name never leaves its place
	text(value: string, x: number, y: number, { size, color = this.colors.text, weight = 400, width = INNER, align = 'left' }: TextStyle): void {
		const { context, style } = this;
		const use = (pixels: number) => { context.font = fontOf(style, pixels, weight); };
		let pixels = size;
		use(pixels);
		while (context.measureText(value).width > width && pixels > size * 0.7) use(--pixels);
		let shown = value;
		while (context.measureText(shown).width > width && shown.length > 1) shown = `${shown.replace(/…$/, '').slice(0, -1).trimEnd()}…`;
		context.save();
		if (style === 'neon' && size > 50 && (color === this.colors.text || color === this.colors.accent)) {
			context.shadowColor = this.colors.accent;
			context.shadowBlur = 26;
		}
		context.fillStyle = color;
		context.textAlign = align;
		context.fillText(shown, x, y);
		context.restore();
	}

	box(x: number, y: number, width: number, height: number, radius: number | number[], color: string, strength = 1): void {
		const { context } = this;
		context.save();
		context.globalAlpha = strength;
		context.beginPath();
		context.roundRect(x, y, width, height, radius);
		context.fillStyle = color;
		context.fill();
		context.restore();
	}

	// An SVG path, with a thin line around it to tell it from its neighbours
	shape(path: string, x: number, y: number, scale: number, color: string, strength = 1): void {
		const { context } = this;
		const shape = new Path2D(path);
		context.save();
		context.translate(x, y);
		context.scale(scale, scale);
		context.globalAlpha = strength;
		context.fillStyle = color;
		context.fill(shape);
		context.globalAlpha = 1;
		context.lineJoin = 'round';
		context.lineWidth = 1.2 / scale;
		context.strokeStyle = this.colors.background;
		context.stroke(shape);
		context.restore();
	}

	dot(x: number, y: number, radius: number, color: string, strength = 1): void {
		this.box(x - radius, y - radius, 2 * radius, 2 * radius, radius, color, strength);
	}

	// A panel lets the blurred poster through
	panel(x: number, y: number, width: number, height: number, radius: number): void {
		this.box(x, y, width, height, radius, this.style === 'cinema' ? 'rgba(255, 255, 255, 0.14)' : this.colors.cards);
	}

	moved(down: number, draw: () => void): void {
		this.context.save();
		this.context.translate(0, down);
		draw();
		this.context.restore();
	}

	// The place of a title, on its corner
	rank(place: number, x: number, y: number, size: number): void {
		const { accent, background } = this.colors;
		// Seen on a poster of the same colour too
		this.box(x - 3, y - 3, size + 6, size + 6, size / 2 + 3, background);
		this.box(x, y, size, size, size / 2, accent);
		this.text(String(place), x + size / 2, y + size * 0.69, { size: size * 0.54, weight: 800, color: textOn(accent), align: 'center', width: size });
	}

	// The title is written when there is no picture. On paper, posters are photos with a white edge.
	poster(image: Poster, title: string, x: number, y: number, width: number, height: number, { radius = 12, isFramed = true } = {}): void {
		const { context, style } = this;
		context.save();
		let [left, top, inner, tall, corner] = [x, y, width, height, style === 'pastel' && radius > 0 ? Math.max(radius, width * 0.09) : style === 'film' || style === 'journal' ? 0 : radius];
		if (style === 'paper' && isFramed) {
			// Small ones stay straight
			if (width > 130) {
				context.translate(x + width / 2, y + height / 2);
				context.rotate(((Math.round(x + y * 3) % 5) - 2) * 0.35 * Math.PI / 180);
				context.translate(-x - width / 2, -y - height / 2);
			}
			context.shadowColor = 'rgba(60, 40, 20, 0.35)';
			context.shadowBlur = 14;
			context.shadowOffsetY = 4;
			this.box(x, y, width, height, 3, '#fffdf8');
			context.shadowColor = 'transparent';
			const edge = Math.max(4, Math.round(width * 0.04));
			[left, top, inner, tall, corner] = [x + edge, y + edge, width - 2 * edge, height - 2 * edge, 1];
		} else if (style === 'neon' && isFramed) {
			context.shadowColor = this.colors.stars;
			context.shadowBlur = 16;
			this.box(x, y, width, height, corner, this.colors.stars);
			context.shadowColor = 'transparent';
			[left, top, inner, tall] = [x + 2, y + 2, width - 4, height - 4];
		} else if (style === 'gala' && isFramed) {
			this.box(x, y, width, height, corner = Math.min(corner, 4), this.colors.accent);
			[left, top, inner, tall] = [x + 3, y + 3, width - 6, height - 6];
		}
		if (image) {
			const scale = Math.max(inner / image.width, tall / image.height);
			context.beginPath();
			context.roundRect(left, top, inner, tall, corner);
			context.clip();
			context.drawImage(image, left + (inner - image.width * scale) / 2, top + (tall - image.height * scale) / 2, image.width * scale, image.height * scale);
			if (style === 'journal') {
				// Black and white, without the filters that iPhone does not have
				context.globalCompositeOperation = 'saturation';
				context.fillStyle = '#808080';
				context.fillRect(left, top, inner, tall);
			}
		} else {
			this.box(left, top, inner, tall, corner, this.colors.cards);
			if (title) this.text(title, left + inner / 2, top + tall / 2, { size: Math.min(28, Math.max(16, inner / 7)), width: inner - 16, align: 'center' });
		}
		context.restore();
	}

	// On several lines, the last one cut. Returns the place of the last.
	paragraph(value: string, x: number, y: number, most: number, look: TextStyle & { width: number }): number {
		const { context, style } = this;
		context.font = fontOf(style, look.size, look.weight);
		const lines: string[] = [];
		for (const word of value.split(' ')) {
			const last = lines[lines.length - 1];
			if (last !== undefined && (lines.length === most || context.measureText(`${last} ${word}`).width <= look.width)) lines[lines.length - 1] = `${last} ${word}`;
			else lines.push(word);
		}
		const step = look.size * 1.2;
		lines.forEach((line, i) => this.text(line, x, y + i * step, look));
		return y + (lines.length - 1) * step;
	}

	// TMDB asks to be named
	footer(margin: number, page = ''): void {
		const y = this.height - 30;
		this.text('Seen & Noted', margin, y, { size: 22, color: this.colors.muted, weight: 600 });
		if (page) this.text(page, WIDTH / 2, y, { size: 22, color: this.colors.muted, weight: 600, align: 'center' });
		this.text(t('recapSource'), WIDTH - margin, y, { size: 22, color: this.colors.muted, align: 'right' });
	}
}
