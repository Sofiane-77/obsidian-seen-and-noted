// The video of an address of YouTube, or null for any other page
export function youtubeId(address: string): string | null {
	let url: URL;
	try {
		url = new URL(address.trim());
	} catch {
		return null;
	}
	const host = url.hostname.replace(/^(www|m)\./, '');
	const id = host === 'youtu.be' ? url.pathname.slice(1)
		: host !== 'youtube.com' && host !== 'youtube-nocookie.com' ? ''
			: url.pathname === '/watch' ? url.searchParams.get('v') ?? '' : /^\/(?:embed|shorts)\/([^/]+)/.exec(url.pathname)?.[1] ?? '';
	return /^[\w-]{11}$/.test(id) ? id : null;
}
