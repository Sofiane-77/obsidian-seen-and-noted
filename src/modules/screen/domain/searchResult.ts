import type { MediaType } from './media';

export interface SearchResult {
	id: number;
	type: MediaType;
	title: string;
	year: string;
	posterPath: string | null;
	overview: string;
	genreIds: number[];
	average: number | null;
	votes: number;
}
