import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const title = (values, text = '') => `---\n${Object.entries({ ...values, tags: '[tvtracker]' }).map(([name, value]) => `${name}: ${value}`).join('\n')}\n---\n${text}`;

export const HEAT = 'Films/Heat.md';
const NOTES = {
	[HEAT]: title({ 'Title': 'Heat', 'Type': 'Movie', 'TMDB ID': 949, 'Status': 'Watched', 'Rating': 4, 'watched': '[2026-01-10]', 'Director': 'Michael Mann', 'Duration': 170 }, 'My words\n'),
	'Films/Ran.md': title({ 'Title': 'Ran', 'Type': 'Movie', 'TMDB ID': 11645, 'Status': 'Watchlist', 'Rating': 0, 'Director': 'Akira Kurosawa', 'Duration': 160 }),
	// With a status of the user
	'Films/Yojimbo.md': title({ 'Title': 'Yojimbo', 'Type': 'Movie', 'TMDB ID': 11878, 'Status': 'This summer', 'Rating': 0, 'Director': 'Akira Kurosawa', 'Duration': 110 }),
	'Films/Dark.md': title({ 'Title': 'Dark', 'Type': 'Series', 'TMDB ID': 70523, 'Status': 'Watching', 'Rating': 5, 'season_episodes': 'S1 (10), S2 (8), S3 (8)', 'total_episodes': 26, 'episodes_seen': 3, 'seen_episodes': 'S1E1-3', 'earlier_runs': '["2024-01-01 → 2024-01-03 · S1E1-4"]', 'episode_dates': '["2024-01-01 · S1E1-4", "2026-02-01 · S1E1-3"]', 'episode_notes': '["S1 · 4/5", "S1E2 · 5/5 · Great"]', 'in_production': 'No' }),
	'Best.md': '---\nseen-and-noted: list\nranked: true\n---\n1. [[Heat]]\n2. [[Dark]]\n',
	'Widget.md': 'Before\n\n```seen-and-noted\nstatus: watchlist\n```\n',
	'Search.md': 'Before\n\n```seen-and-noted\nsearch: type:film statut:à-voir\n```\n',
	'Embed.md': 'Before\n\n![[Posters.base]]\n',
	'Posters.base': 'filters: file.inFolder("Films")\nviews:\n  - type: seen-and-noted-posters\n    name: Posters\n',
};

// Four titles that everyone knows, no key and no account
export function makeVault(path, root) {
	const folder = join(path, '.obsidian/plugins/seen-and-noted');
	mkdirSync(folder, { recursive: true });
	mkdirSync(join(path, 'Films'));
	for (const [name, content] of Object.entries(NOTES)) writeFileSync(join(path, name), content);
	for (const name of ['main.js', 'manifest.json', 'styles.css']) cpSync(join(root, name), join(folder, name));
	writeFileSync(join(folder, 'data.json'), JSON.stringify({ folder: 'Films', country: 'US', hidesWelcome: true, ownStatuses: [{ name: 'This summer', as: 'Watchlist', type: '' }] }));
	// Obsidian can read its own file while it writes it the first time
	writeFileSync(join(path, '.obsidian/app.json'), '{}');
	writeFileSync(join(path, '.obsidian/appearance.json'), '{}');
	writeFileSync(join(path, '.obsidian/community-plugins.json'), '["seen-and-noted"]');
}
