import type { RawAges } from './ageRating';

export type ReleaseKind = 'cinema' | 'digital' | 'disc' | 'tv';
export interface ReleaseDay { kind: ReleaseKind; date: string }
// Numbers of TMDB. The premieres (1) are not for the public.
const KINDS: Record<ReleaseKind, number[]> = { cinema: [2, 3], digital: [4], disc: [5], tv: [6] };

// The first day of each kind in the country of the user
export function releaseDays({ release_dates }: RawAges, country: string): ReleaseDay[] {
	const all = release_dates?.results?.find(({ iso_3166_1 }) => iso_3166_1 === country)?.release_dates ?? [];
	return (Object.keys(KINDS) as ReleaseKind[]).flatMap(kind => {
		const date = all.filter(({ type }) => KINDS[kind].includes(type ?? 0)).map(({ release_date }) => (release_date ?? '').slice(0, 10)).filter(Boolean).sort()[0];
		return date ? [{ kind, date }] : [];
	});
}

export interface BoxOffice { budget: number | null; revenue: number | null; times: number | null }
// Some films have 1 or 60 there: millions, or a mistake
const LEAST = 10_000;

export function boxOffice({ budget = 0, revenue = 0 }: { budget?: number; revenue?: number }): BoxOffice | null {
	const real = (value: number) => value >= LEAST ? value : null;
	const [cost, earned] = [real(budget), real(revenue)];
	return cost === null && earned === null ? null : { budget: cost, revenue: earned, times: cost !== null && earned !== null ? earned / cost : null };
}
