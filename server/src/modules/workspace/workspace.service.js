import { AppError } from '../../middleware/errorHandler.js';
import { workspaceRepository } from './workspace.repository.js';
import { DEFAULT_STARTER_GRAPH } from './defaultGraph.js';
import { writeBehindCache } from '../../realtime/writeBehindCache.js';

export const workspaceService = {
  async resolveUserRole(workspace, userId) {
    if (!workspace) {
      throw new AppError('Workspace not found', 404, 'WORKSPACE_NOT_FOUND');
    }
    if (workspace.ownerId === userId) return 'owner';

    const membership = await workspaceRepository.getMembership(workspace.id, userId);
    if (membership) return membership.role;

    if (workspace.isPublic) return 'editor';
    return null;
  },

  async assertAccess(workspaceId, userId, requiredRoles = ['owner', 'editor', 'viewer']) {
    const ws = await workspaceRepository.findById(workspaceId);
    const role = await this.resolveUserRole(ws, userId);
    if (!role || !requiredRoles.includes(role)) {
      throw new AppError('You do not have permission to access this workspace', 403, 'FORBIDDEN');
    }
    return { workspace: ws, role };
  },

  async listWorkspaces(userId) {
    const list = await workspaceRepository.listAccessibleByUser(userId);
    if (list.length === 0) {
      const starter = await this.createWorkspace(userId, {
        name: 'Distributed E-Commerce Core',
        description: 'Starter architecture with Edge LB, API Gateway, Microservices, Redis Cache & PostgreSQL',
        isPublic: true,
        graphJson: DEFAULT_STARTER_GRAPH,
      });
      return [{ ...starter, role: 'owner' }];
    }
    return list;
  },

  async createWorkspace(userId, data) {
    const graphJson = data.graphJson || DEFAULT_STARTER_GRAPH;
    const ws = await workspaceRepository.create({
      name: data.name,
      description: data.description || '',
      ownerId: userId,
      isPublic: data.isPublic ?? true,
      graphJson,
    });
    return ws;
  },

  async getWorkspace(workspaceId, userId) {
    const { workspace, role } = await this.assertAccess(workspaceId, userId, [
      'owner',
      'editor',
      'viewer',
    ]);
    // Read latest hot state from Redis write-behind cache if active
    const liveGraph = await writeBehindCache.getOrHydrateGraph(workspaceId);
    return {
      ...workspace,
      graphJson: liveGraph || workspace.graphJson,
      role,
    };
  },

  async updateWorkspace(workspaceId, userId, updates) {
    const { workspace } = await this.assertAccess(workspaceId, userId, ['owner', 'editor']);
    const metaUpdates = {};
    if (updates.name !== undefined) metaUpdates.name = updates.name;
    if (updates.description !== undefined) metaUpdates.description = updates.description;
    if (updates.isPublic !== undefined) {
      if (workspace.ownerId !== userId) {
        throw new AppError('Only the workspace owner can change visibility', 403, 'FORBIDDEN');
      }
      metaUpdates.isPublic = updates.isPublic;
    }

    let updated = workspace;
    if (Object.keys(metaUpdates).length > 0) {
      updated = await workspaceRepository.updateMetadata(workspaceId, metaUpdates);
    }
    if (updates.graphJson) {
      updated = await workspaceRepository.persistGraphSnapshot(workspaceId, updates.graphJson);
      await writeBehindCache.invalidateWorkspace(workspaceId, updates.graphJson);
    }
    return updated;
  },

  async flushWorkspace(workspaceId, userId) {
    await this.assertAccess(workspaceId, userId, ['owner', 'editor']);
    const flushed = await writeBehindCache.flushWorkspace(workspaceId);
    return { flushed: Boolean(flushed), stats: writeBehindCache.getStats() };
  },

  async createSnapshot(workspaceId, userId, label) {
    const { workspace } = await this.assertAccess(workspaceId, userId, ['owner', 'editor']);
    const liveGraph = (await writeBehindCache.getOrHydrateGraph(workspaceId)) || workspace.graphJson;
    await writeBehindCache.flushWorkspace(workspaceId);
    const refreshed = await workspaceRepository.findById(workspaceId);
    return workspaceRepository.createSnapshot({
      workspaceId,
      version: refreshed.version,
      label,
      graphJson: liveGraph,
      createdBy: userId,
    });
  },

  async listSnapshots(workspaceId, userId) {
    await this.assertAccess(workspaceId, userId, ['owner', 'editor', 'viewer']);
    return workspaceRepository.listSnapshots(workspaceId);
  },

  async restoreSnapshot(workspaceId, userId, snapshotId) {
    await this.assertAccess(workspaceId, userId, ['owner', 'editor']);
    const snap = await workspaceRepository.findSnapshotById(workspaceId, snapshotId);
    if (!snap) {
      throw new AppError('Snapshot not found', 404, 'SNAPSHOT_NOT_FOUND');
    }
    const updated = await workspaceRepository.persistGraphSnapshot(workspaceId, snap.graphJson);
    await writeBehindCache.invalidateWorkspace(workspaceId, snap.graphJson);
    return updated;
  },

  async addMember(workspaceId, userId, { email, role }) {
    await this.assertAccess(workspaceId, userId, ['owner']);
    const targetUser = await workspaceRepository.findUserByEmail(email.toLowerCase());
    if (!targetUser) {
      throw new AppError('Target user not found', 404, 'USER_NOT_FOUND');
    }
    return workspaceRepository.upsertMember(workspaceId, targetUser.id, role);
  },

  async deleteWorkspace(workspaceId, userId) {
    await this.assertAccess(workspaceId, userId, ['owner']);
    await writeBehindCache.invalidateWorkspace(workspaceId, null);
    await workspaceRepository.deleteWorkspace(workspaceId);
  },
};
