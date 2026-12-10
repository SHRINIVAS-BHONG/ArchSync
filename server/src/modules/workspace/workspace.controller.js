import { asyncHandler } from '../../middleware/errorHandler.js';
import { writeBehindCache } from '../../realtime/writeBehindCache.js';
import { workspaceService } from './workspace.service.js';
import {
  createWorkspaceSchema,
  updateWorkspaceSchema,
  createSnapshotSchema,
  addMemberSchema,
} from './workspace.validation.js';

export const workspaceController = {
  list: asyncHandler(async (req, res) => {
    const items = await workspaceService.listWorkspaces(req.user.id);
    res.status(200).json({ workspaces: items });
  }),

  create: asyncHandler(async (req, res) => {
    const input = createWorkspaceSchema.parse(req.body);
    const workspace = await workspaceService.createWorkspace(req.user.id, input);
    res.status(201).json({ workspace });
  }),

  getById: asyncHandler(async (req, res) => {
    const workspace = await workspaceService.getWorkspace(req.params.id, req.user.id);
    res.status(200).json({ workspace, cacheStats: writeBehindCache.getStats() });
  }),

  update: asyncHandler(async (req, res) => {
    const input = updateWorkspaceSchema.parse(req.body);
    const workspace = await workspaceService.updateWorkspace(req.params.id, req.user.id, input);
    res.status(200).json({ workspace });
  }),

  flush: asyncHandler(async (req, res) => {
    const result = await workspaceService.flushWorkspace(req.params.id, req.user.id);
    res.status(200).json(result);
  }),

  createSnapshot: asyncHandler(async (req, res) => {
    const input = createSnapshotSchema.parse(req.body);
    const snapshot = await workspaceService.createSnapshot(req.params.id, req.user.id, input.label);
    res.status(201).json({ snapshot });
  }),

  listSnapshots: asyncHandler(async (req, res) => {
    const snapshots = await workspaceService.listSnapshots(req.params.id, req.user.id);
    res.status(200).json({ snapshots });
  }),

  restoreSnapshot: asyncHandler(async (req, res) => {
    const workspace = await workspaceService.restoreSnapshot(
      req.params.id,
      req.user.id,
      req.params.snapshotId
    );
    res.status(200).json({ workspace });
  }),

  addMember: asyncHandler(async (req, res) => {
    const input = addMemberSchema.parse(req.body);
    const member = await workspaceService.addMember(req.params.id, req.user.id, input);
    res.status(200).json({ member });
  }),

  remove: asyncHandler(async (req, res) => {
    await workspaceService.deleteWorkspace(req.params.id, req.user.id);
    res.status(204).send();
  }),

  cacheStats: asyncHandler(async (_req, res) => {
    res.status(200).json({ stats: writeBehindCache.getStats() });
  }),
};
