import { UserError } from '../../../core/userError';
import { failedTitles } from '../domain/failures';
import { t } from '../i18n';

export interface Failure { path: string; error: unknown }

// Takes changes back, the last one first. One that fails does not stop the others. Only the earlier ones of the same
// note wait with it: their values are under its own. left: what can be asked
// again, in the same order, with what was not reached when it is stopped.
export async function takeBack<T>(changes: readonly T[], pathsOf: (change: T) => (string | undefined)[], back: (change: T) => Promise<unknown>, isCancelled = () => false): Promise<{ left: T[]; failed: Failure[] }> {
	const waiting = new Set<string>();
	const left: T[] = [];
	const failed: Failure[] = [];
	for (const change of [...changes].reverse()) {
		if (isCancelled()) {
			left.unshift(change);
			continue;
		}
		const paths = pathsOf(change).filter(path => path !== undefined);
		if (!paths.some(path => waiting.has(path))) {
			try {
				await back(change);
				continue;
			} catch (error) {
				failed.push({ path: paths[0] ?? '', error });
			}
		}
		paths.forEach(path => waiting.add(path));
		left.unshift(change);
	}
	return { left, failed };
}

// Obsidian quotes the lines around the mistake: too long for a message
const isMistake = (error: unknown) => error instanceof Error && error.name.startsWith('YAML');

// What to tell the user about the notes that are not back yet
export function notBack(failed: readonly Failure[], describe: (error: unknown) => string): UserError {
	const titles = failed.map(({ path, error }) => ({ title: path.replace(/^.*\/|\.md$/g, ''), reason: isMistake(error) ? t('propertiesUnreadable') : describe(error) }));
	return new UserError(t('undoFailed', { count: failed.length, titles: failedTitles(titles) }));
}
