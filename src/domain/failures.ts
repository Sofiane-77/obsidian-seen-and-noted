const SHOWN = 5;

// The titles that failed, each with its reason. A reason they all share, such as being offline, is only said once.
export function failedTitles(failed: { title: string; reason: string }[]): string {
	const shown = failed.slice(0, SHOWN);
	const more = failed.length > SHOWN ? '…' : '';
	const [first] = failed;
	if (first && failed.length > 1 && failed.every(({ reason }) => reason === first.reason)) return `${shown.map(({ title }) => title).join(', ')}${more || '.'} ${first.reason}`;
	return shown.map(({ title, reason }) => `${title} (${reason})`).join(', ') + more;
}
