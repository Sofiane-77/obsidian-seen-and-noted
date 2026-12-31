import type { HttpRequest, HttpSend } from './jellyfin';
import type { HttpResponse } from './tmdb';

export type PlayerErrorCode = 'offline' | 'unavailable' | 'expired' | 'code-expired' | 'refused' | 'limit' | 'full' | 'empty' | 'missing';

export class PlayerError extends Error {
	constructor(readonly code: PlayerErrorCode, readonly player: string) {
		super(`${player}: ${code}`);
	}
}

// A code the user accepts on the site of the app: no password goes through Seen & Noted
export interface Pairing<T> {
	// Empty: the site sends the user back to Obsidian by itself
	code: string;
	link: string;
	// The site shows a long code to bring back here. False: this is not one.
	paste?: (text: string) => boolean;
	// In milliseconds
	interval: number;
	// Null until the code is accepted
	check(): Promise<T | null>;
}

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
export const isOk = ({ status }: HttpResponse) => status >= 200 && status < 300;

// The page to open comes from the network: it has to be one of the app
export function isPageOf(link: string, domain: string): boolean {
	try {
		const { protocol, hostname, username, password } = new URL(link);
		return protocol === 'https:' && !username && !password && (hostname === domain || hostname.endsWith(`.${domain}`));
	} catch {
		return false;
	}
}

export async function ask(send: HttpSend, player: string, request: HttpRequest): Promise<HttpResponse> {
	try {
		return await send(request);
	} catch {
		throw new PlayerError('offline', player);
	}
}
