import { createScanService } from './scan-service.mjs';
import { createWorkspaceService } from './workspace-service.mjs';
import { registerWorkspaceRoutes } from './workspace-routes.mjs';
import { fileURLToPath } from 'node:url';
import { createFeatureStore } from './feature-store.mjs';
import { registerContactRoutes } from './contacts/register.mjs';
import { registerStickerRoutes } from './stickers/register.mjs';
import { registerMomentsRoutes } from './moments/register.mjs';
import { registerChatRoutes } from './chats/register.mjs';
import { registerRecentChats } from './chats/recent.mjs';
import { openSettings, registerSettingsRoutes } from './settings.mjs';
import { readTestContact } from './contact-scope.mjs';

/** Boundary: this platform owns /api/wechat only; no central route table is modified. */
export async function register({ router, onDispose }) {
  const service = createScanService();
  router.get('/instances', () => service.scan());
  onDispose(() => service.dispose());
  const directory = fileURLToPath(new URL('../../../.local/wechat/', import.meta.url));
  const [settings, testContactId] = await Promise.all([openSettings(directory), readTestContact(directory)]);
  const workspace = createWorkspaceService({ directory, testContactId, scan: () => service.scan({ fresh: true }) });
  // Restore starts alongside panel discovery. The first state read shares this attempt.
  registerWorkspaceRoutes(router, workspace, workspace.restore());
  registerSettingsRoutes(router, settings);
  const context = { workspace, settings, store: createFeatureStore({ directory }) };
  registerContactRoutes(router, context);
  registerStickerRoutes(router, context);
  registerMomentsRoutes(router, context);
  const recents = registerRecentChats(router, context);
  onDispose(registerChatRoutes(router, workspace, directory, settings, recents));
  onDispose(() => workspace.dispose());
}
