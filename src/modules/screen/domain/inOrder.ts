// The order chosen by the user. What was added since then comes after its usual neighbour.
export function inOrder<T extends string>(all: readonly T[], saved: readonly string[]): T[] {
	const result = all.filter(name => saved.includes(name)).sort((a, b) => saved.indexOf(a) - saved.indexOf(b));
	all.forEach((name, i) => {
		if (result.includes(name)) return;
		const previous = all[i - 1];
		result.splice(previous === undefined ? 0 : result.indexOf(previous) + 1, 0, name);
	});
	return result;
}
