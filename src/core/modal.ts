import { FuzzySuggestModal, Modal, SuggestModal } from 'obsidian';
import type { MediaModule } from './module';

// Windows of a module: still open when it stops, they are closed with it
export abstract class ModuleModal extends Modal {
	constructor(private readonly owner: MediaModule) {
		super(owner.app);
	}

	open(): void {
		this.owner.opened(this);
		super.open();
	}

	close(): void {
		this.owner.closed(this);
		super.close();
	}
}

export abstract class ModuleSuggestModal<T> extends SuggestModal<T> {
	constructor(private readonly owner: MediaModule) {
		super(owner.app);
	}

	open(): void {
		this.owner.opened(this);
		super.open();
	}

	close(): void {
		this.owner.closed(this);
		super.close();
	}
}

export abstract class ModuleFuzzyModal<T> extends FuzzySuggestModal<T> {
	constructor(private readonly owner: MediaModule) {
		super(owner.app);
	}

	open(): void {
		this.owner.opened(this);
		super.open();
	}

	close(): void {
		this.owner.closed(this);
		super.close();
	}
}
