export interface Move { dx: number; dy: number; time: number }

const SHORTEST = 60;
const LONGEST_TIME = 700;

// 1: to the next one, the finger going left. Slow, short or slanted moves are something else.
export function swipeStep({ dx, dy, time }: Move): -1 | 1 | null {
	if (Math.abs(dx) < SHORTEST || Math.abs(dx) < Math.abs(dy) * 2 || time > LONGEST_TIME) return null;
	return dx < 0 ? 1 : -1;
}
