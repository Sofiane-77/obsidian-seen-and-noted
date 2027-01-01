import { toLocalDate } from '../domain/dates';
import type { ScreenModule } from '../module';

// An evening
const COMPANY_LASTS = 12 * 60 * 60 * 1000;

// Who is there tonight, until Obsidian is closed
export class Company {
	constructor(private readonly plugin: ScreenModule) {}

	// The paths of their notes and their names
	private readonly tonight = { paths: new Set<string>(), names: [] as string[], at: 0 };

	isWith(path: string): boolean {
		return this.tonight.paths.has(path);
	}

	watchWith(path: string, isThere: boolean): void {
		if (isThere) this.tonight.paths.add(path);
		else this.tonight.paths.delete(path);
	}

	// Told by the screen that reads their notes
	setCompany(names: string[]): void {
		Object.assign(this.tonight, { names, at: Date.now() });
	}

	// For a viewing of this evening, even noted after midnight
	companyOn(date: string): string[] {
		const { names, at } = this.tonight;
		const isTonight = date === toLocalDate(new Date()) || date === toLocalDate(new Date(at));
		return this.plugin.shows('together') && this.plugin.shows('company') && isTonight && Date.now() - at < COMPANY_LASTS ? names : [];
	}
}
