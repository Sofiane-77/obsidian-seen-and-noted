import type { Media } from './media';

export interface Goal {
	year: number;
	count: number;
	target: number;
	// Films ahead of an even pace over the year. Negative when late.
	ahead: number;
}

// Every viewing of a film counts, also when it is seen again
export function goalProgress(items: Media[], target: number, today: string): Goal {
	const year = Number(today.slice(0, 4));
	const count = items.filter(({ type }) => type === 'Movie').reduce((total, { watched }) => total + watched.filter(date => date.startsWith(`${year}-`) && date <= today).length, 0);
	const [, month = 1, day = 1] = today.split('-').map(Number);
	const start = Date.UTC(year, 0, 1);
	const elapsed = (Date.UTC(year, month - 1, day + 1) - start) / (Date.UTC(year + 1, 0, 1) - start);
	return { year, count, target, ahead: count - Math.floor(target * elapsed) };
}

// By year: { 2026: 120 }. 0: no goal, on purpose.
export type Goals = Record<string, number>;

// A year without its own goal goes on with the one before. "base" is the goal saved before each year had one.
export function goalOf(goals: Goals, year: number, base: number): number {
	const own = goals[year];
	if (own !== undefined) return own;
	const last = Object.keys(goals).map(Number).filter(other => other < year).sort((a, b) => b - a)[0];
	return last === undefined ? base : goals[last] ?? base;
}

// The next year is only talked about when people start to think of it
export function nextGoalYear(today: string): number | null {
	const [year = 0, month] = today.split('-').map(Number);
	return month === 12 ? year + 1 : null;
}
