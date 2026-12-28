// Runs the tasks a few at a time. A failure does not stop the others.
export async function runPool<T>(items: T[], size: number, task: (item: T) => Promise<void>, isCancelled = () => false): Promise<{ done: number; failed: { item: T; error: unknown }[] }> {
	const failed: { item: T; error: unknown }[] = [];
	let next = 0;
	let done = 0;
	const worker = async () => {
		while (next < items.length && !isCancelled()) {
			const item = items[next++] as T;
			try {
				await task(item);
				done++;
			} catch (error) {
				failed.push({ item, error });
			}
		}
	};
	await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
	return { done, failed };
}
