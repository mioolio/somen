import { createScanService } from './scan-service.mjs';
import { createWorkspaceService } from './workspace-service.mjs';
import { registerWorkspaceRoutes } from './workspace-routes.mjs';
import { fileURLToPath } from 'node:url';
import { createFeatureStore } from './feature-store.mjs';
import { registerContactRoutes } from './contacts/register.mjs';
import { registerStickerRoutes } from './stickers/register.mjs';
import { registerMomentsRoutes } from './moments/register.mjs';
import { registerChatRoutes } from './chats/register.mjs';

/** Boundary: this platform owns /api/wechat only; no central route table is modified. */
export function register({ router, onDispose }) {
  const service = createScanService();
  router.get('/instances', () => service.scan());
  onDispose(() => service.dispose());
  const directory = fileURLToPath(new URL('../../../.local/wechat/', import.meta.url));
  const workspace = createWorkspaceService({ directory });
  registerWorkspaceRoutes(router, workspace);
  const context = { workspace, store: createFeatureStore({ directory }) };
  registerContactRoutes(router, context);
  registerStickerRoutes(router, context);
  registerMomentsRoutes(router, context);
  onDispose(registerChatRoutes(router, workspace, directory));
  onDispose(() => workspace.dispose());
  // Restore in the background so slow OS metadata cannot stall plugin registration.
  void workspace.restore();
}
