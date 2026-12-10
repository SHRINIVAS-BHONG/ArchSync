import { Router } from 'express';
import { authGuard } from '../../middleware/authGuard.js';
import { workspaceController } from './workspace.controller.js';

const router = Router();

router.use(authGuard);

router.get('/', workspaceController.list);
router.post('/', workspaceController.create);
router.get('/metrics/cache', workspaceController.cacheStats);
router.get('/:id', workspaceController.getById);
router.patch('/:id', workspaceController.update);
router.delete('/:id', workspaceController.remove);
router.post('/:id/flush', workspaceController.flush);
router.get('/:id/snapshots', workspaceController.listSnapshots);
router.post('/:id/snapshots', workspaceController.createSnapshot);
router.post('/:id/snapshots/:snapshotId/restore', workspaceController.restoreSnapshot);
router.post('/:id/members', workspaceController.addMember);

export const workspaceRoutes = router;
