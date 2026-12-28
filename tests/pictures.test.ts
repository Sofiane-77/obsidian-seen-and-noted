import { describe, expect, it } from 'vitest';
import { flow, lookOf, PICTURE_STYLES, STYLE_LOOKS, wallSize } from '../src/domain/pictures';
import { contrast } from '../src/domain/theme';

describe('pictures', () => {
	it('uses the usual picture when the choice is missing or unknown', () => {
		expect(lookOf('recap', {})).toEqual({ style: 'simple', layout: 'full', format: 'auto' });
		expect(lookOf('tierList', { style: 'gone', tierList: 'mosaic', format: 'x' })).toEqual({ style: 'simple', layout: 'grid', format: 'auto' });
		expect(lookOf('grid', { style: 'paper', grid: 'first', recap: 'wall', format: 'story' })).toEqual({ style: 'paper', layout: 'first', format: 'story' });
	});
	it.each(PICTURE_STYLES)('%s can be read', style => {
		const { colors, end } = STYLE_LOOKS[style];
		for (const background of [colors.background, end ?? colors.background, colors.cards]) {
			expect(contrast(colors.text, background)).toBeGreaterThan(7);
			expect(contrast(colors.muted, background)).toBeGreaterThan(4.4);
			expect(contrast(colors.accent, background)).toBeGreaterThan(3);
		}
	});
	it('fills the rows of the wall', () => {
		expect([134, 24, 23, 9, 3, 2, 1].map(count => wallSize(count).join('×'))).toEqual(['6×4', '6×4', '5×3', '4×2', '3×1', '2×1', '1×1']);
	});
	it('writes titles on lines', () => {
		expect(flow(['Heat', 'Ran', 'A very long title', 'Up'], 12, text => text.length)).toEqual(['Heat · Ran', 'A very long title', 'Up']);
		expect(flow([], 10, text => text.length)).toEqual([]);
	});
});
