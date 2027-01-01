import { ModuleFuzzyModal } from '../../../core/modal';
import { type Topic } from '../domain/dogDie';
import { t } from '../i18n';
import type { ScreenModule } from '../module';

// One of their 280 subjects or so
export class TopicPicker extends ModuleFuzzyModal<Topic> {
	constructor(plugin: ScreenModule, private readonly topics: Topic[], private readonly onPick: (topic: Topic) => void) {
		super(plugin);
		this.setPlaceholder(t('dogDieTopicSearch'));
	}

	getItems(): Topic[] {
		return this.topics;
	}

	getItemText({ name }: Topic): string {
		return name;
	}

	onChooseItem(topic: Topic): void {
		this.onPick(topic);
	}
}
