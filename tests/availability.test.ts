import { describe, expect, it } from 'vitest';
import { arrivals, checkTitle } from '../src/modules/screen/domain/availability';

describe('availability', () => {
	const first = checkTitle(undefined, ['Netflix'], '2026-01-01');
	it('learns first, then tells what arrives', () => {
		expect(first.news).toEqual({});
		const next = checkTitle(first, ['Netflix', 'Canal+'], '2026-01-02');
		expect(next.news).toEqual({ 'Canal+': '2026-01-02' });
		expect(arrivals(next, ['Netflix', 'Canal+'], '2026-01-05')).toEqual({ platforms: ['Canal+'], since: '2026-01-02' });
		expect(arrivals(next, ['Netflix'], '2026-01-05')).toBeNull();
	});
	it('ignores a short absence, not a long one', () => {
		const gone = checkTitle(first, [], '2026-01-03');
		expect(checkTitle(gone, ['Netflix'], '2026-01-05').news).toEqual({});
		expect(checkTitle(gone, ['Netflix'], '2026-02-01').news).toEqual({ Netflix: '2026-02-01' });
	});
	it('says nothing new after a long pause', () => {
		expect(checkTitle(first, ['Netflix'], '2026-06-01').news).toEqual({});
	});
	it('forgets what left, and old news', () => {
		const next = checkTitle(first, ['Canal+'], '2026-01-02');
		expect(arrivals(checkTitle(next, [], '2026-01-03'), ['Canal+'], '2026-01-03')).toBeNull();
		expect(arrivals(checkTitle(next, ['Canal+'], '2026-03-01'), ['Canal+'], '2026-03-01')).toBeNull();
	});
});
