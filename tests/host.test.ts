import { expect, test, vi } from 'vitest';
import { hostOf, startPlugin } from './support/plugin';
import { FakeVault } from './support/vault';

test('the welcome opens when the person turns the plugin on', async () => {
	const plugin = await startPlugin(new FakeVault());
	const open = vi.spyOn(plugin.navigator, 'openLibrary').mockResolvedValue();
	expect(open).not.toHaveBeenCalled();
	hostOf(plugin).onUserEnable();
	expect(open).toHaveBeenCalledOnce();
});
