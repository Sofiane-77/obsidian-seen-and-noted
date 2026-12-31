// The work of a module that is stopped goes no further. Nothing to say to the user.
export class StoppedError extends Error {
	constructor() {
		super('Stopped');
		this.name = 'StoppedError';
	}
}

// A request that is given up as soon as the signal says so: what was waiting for the answer never writes it
export function gated<A extends unknown[], R>(signal: AbortSignal, request: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
	return (...args) => new Promise<R>((resolve, reject) => {
		if (signal.aborted) return reject(new StoppedError());
		const stop = () => reject(new StoppedError());
		signal.addEventListener('abort', stop, { once: true });
		void (async () => request(...args))().then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
	});
}
