export type PictureKind = 'poster' | 'banner';

const hasFile = (event: DragEvent) => event.dataTransfer?.types.includes('Files') === true;

// A picture dragged from the computer or from a browser. The places that take it show themselves during the move.
export function acceptPictures(page: HTMLElement, places: { element: HTMLElement; kind: PictureKind; label: string }[], onDrop: (kind: PictureKind, file: File) => void): void {
	const listen = (element: HTMLElement, name: 'dragover' | 'dragleave' | 'drop', action: (event: DragEvent) => void) => {
		element.addEventListener(name, event => {
			if (!hasFile(event)) return;
			// Obsidian would open the file or import it
			event.preventDefault();
			action(event);
		});
	};
	const stop = () => {
		page.removeClass('is-dropping');
		places.forEach(({ element }) => element.removeClass('is-over'));
	};
	// Null outside the window
	const left = (event: DragEvent, element: HTMLElement) => !element.contains(event.relatedTarget as Node | null);

	places.forEach(({ element, label }) => element.setAttribute('data-drop', label));
	const placeOf = ({ target }: DragEvent) => places.find(({ element }) => element.contains(target as Node));
	listen(page, 'dragover', event => {
		const place = placeOf(event);
		page.addClass('is-dropping');
		places.forEach(({ element }) => element.toggleClass('is-over', element === place?.element));
		if (event.dataTransfer) event.dataTransfer.dropEffect = place ? 'copy' : 'none';
	});
	listen(page, 'dragleave', event => { if (left(event, page)) stop(); });
	listen(page, 'drop', event => {
		event.stopPropagation();
		const place = placeOf(event);
		const [file] = Array.from(event.dataTransfer?.files ?? []);
		stop();
		if (place && file) onDrop(place.kind, file);
	});
}
