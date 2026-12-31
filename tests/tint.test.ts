import { expect, it } from 'vitest';
import { tintOf } from '../src/modules/screen/domain/tint';

const pixels = (...colors: [number, number, number, number][]) => colors.flatMap(([red, green, blue, count]) => Array.from({ length: count }, () => [red, green, blue, 255]).flat());

it('finds the colour of a poster', () => {
	expect(tintOf(pixels([200, 20, 20, 50], [0, 0, 0, 50]))).toMatch(/^hsl\(0 /);
	expect(tintOf(pixels([20, 60, 200, 60], [200, 20, 20, 20]))).toMatch(/^hsl\(22\d /);
});
it('leaves alone a poster without colour, or with a drop of it', () => {
	expect(tintOf(pixels([128, 128, 128, 40], [255, 255, 255, 40], [5, 5, 5, 20]))).toBeNull();
	expect(tintOf(pixels([128, 128, 128, 98], [200, 20, 20, 2]))).toBeNull();
	expect(tintOf([])).toBeNull();
});
it('always has the same lightness', () => expect(tintOf(pixels([255, 200, 200, 10], [90, 0, 0, 90]))).toMatch(/ 75% 50%\)$/));
