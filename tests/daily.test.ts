import { describe, expect, it } from 'vitest';
import { dailyLine, insertLine } from '../src/modules/screen/domain/dailyNote';
import { countEstimated, countUndated } from '../src/modules/screen/domain/recap';
import { computeStats } from '../src/modules/screen/domain/stats';
import { groupByCreation, withEstimate } from '../src/modules/screen/domain/watchDates';
import { media } from './helpers';

describe('daily note', () => {
	it('fills the line, without a trailing space', () => {
		expect(dailyLine('- {{lien}} {{note}}', { lien: '[[A]]', rating: '4/5' })).toBe('- [[A]] 4/5');
		expect(dailyLine('- {{link}} {{rating}}', { link: '[[A]]', rating: '' })).toBe('- [[A]]');
	});
	it('adds at the end', () => {
		expect(insertLine('', '- A', '')).toBe('- A\n');
		expect(insertLine('text', '- A', '')).toBe('text\n- A\n');
		expect(insertLine('text\r\n', '- A', '')).toBe('text\r\n- A\r\n');
	});
	it('adds at the end of the section', () => {
		expect(insertLine('# Day\n## Films\n\n- A\n### Late\n- B\n\n## Work\n- C\n', '- X', 'films')).toBe('# Day\n## Films\n\n- A\n### Late\n- B\n- X\n\n## Work\n- C\n');
		expect(insertLine('## Films\n## Work\n', '- X', '## Films')).toBe('## Films\n\n- X\n\n## Work\n');
		expect(insertLine('## Films\n\n\n## Work\n', '- X', '## Films')).toBe('## Films\n\n- X\n\n\n## Work\n');
		expect(insertLine('## Films', '- X', 'Films')).toBe('## Films\n\n- X\n');
	});
	it('creates a missing heading', () => {
		expect(insertLine('text\n', '- X', 'Films')).toBe('text\n\n## Films\n\n- X\n');
		expect(insertLine('', '- X', '### Films')).toBe('### Films\n\n- X\n');
	});
	it('ignores properties and code', () => {
		const content = '---\n# Films\na: 1\n---\n```\n# Films\n```\n';
		expect(insertLine(content, '- X', 'Films')).toBe(`${content}\n## Films\n\n- X\n`);
	});
});

describe('creation date', () => {
	const day = new Date(2026, 4, 3, 12).getTime();
	it('dates watched titles only', () => {
		expect(withEstimate(media(), day)).toMatchObject({ watched: ['2026-05-03'], isDateEstimated: true });
		for (const item of [media({ watched: ['2025-01-01'] }), media({ Status: 'Watchlist' }), media({ release_date: '2026-06-01' })]) {
			expect(withEstimate(item, day)).toBe(item);
		}
	});
	it('counts in the year and can still be checked', () => {
		const items = [withEstimate(media({ Duration: 100 }), day), media()];
		expect(computeStats(items, 2026)).toMatchObject({ movies: 1, viewings: 1, minutes: 100 });
		expect([countEstimated(items, 2026), countEstimated(items, 2025), countEstimated(items, null), countUndated(items)]).toEqual([1, 0, 1, 1]);
		expect(groupByCreation(items, () => day)[0]?.items).toHaveLength(2);
	});
});
