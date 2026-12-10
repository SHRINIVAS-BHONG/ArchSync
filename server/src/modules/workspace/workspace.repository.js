import { eq, desc, and, or, inArray, sql } from 'drizzle-orm';
import { getDb } from '../../config/db.js';
import {
  workspaces,
  workspaceMembers,
  architectureSnapshots,
  users,
} from '../../config/db.schema.js';

export const workspaceRepository = {
  async create({ name, description, ownerId, isPublic, graphJson }) {
    const db = getDb();
    const [ws] = await db
      .insert(workspaces)
      .values({ name, description, ownerId, isPublic, graphJson, version: 1 })
      .returning();

    await db.insert(workspaceMembers).values({
      workspaceId: ws.id,
      userId: ownerId,
      role: 'owner',
    });

    return ws;
  },

  async findById(id) {
    const db = getDb();
    const rows = await db.select().from(workspaces).where(eq(workspaces.id, id)).limit(1);
    return rows[0] ?? null;
  },

  async listAccessibleByUser(userId) {
    const db = getDb();
    const memberRows = await db
      .select({ workspaceId: workspaceMembers.workspaceId, role: workspaceMembers.role })
      .from(workspaceMembers)
      .where(eq(workspaceMembers.userId, userId));

    const roleByWs = new Map(memberRows.map((m) => [m.workspaceId, m.role]));
    const memberWsIds = memberRows.map((m) => m.workspaceId);

    const rows = await db
      .select({
        id: workspaces.id,
        name: workspaces.name,
        description: workspaces.description,
        ownerId: workspaces.ownerId,
        isPublic: workspaces.isPublic,
        version: workspaces.version,
        updatedAt: workspaces.updatedAt,
        createdAt: workspaces.createdAt,
      })
      .from(workspaces)
      .where(
        memberWsIds.length > 0
          ? or(
              eq(workspaces.isPublic, true),
              eq(workspaces.ownerId, userId),
              inArray(workspaces.id, memberWsIds)
            )
          : or(eq(workspaces.isPublic, true), eq(workspaces.ownerId, userId))
      )
      .orderBy(desc(workspaces.updatedAt))
      .limit(50);

    return rows.map((r) => ({
      ...r,
      role: r.ownerId === userId ? 'owner' : roleByWs.get(r.id) || (r.isPublic ? 'editor' : 'viewer'),
    }));
  },

  async getMembership(workspaceId, userId) {
    const db = getDb();
    const rows = await db
      .select()
      .from(workspaceMembers)
      .where(
        and(eq(workspaceMembers.workspaceId, workspaceId), eq(workspaceMembers.userId, userId))
      )
      .limit(1);
    return rows[0] ?? null;
  },

  async upsertMember(workspaceId, userId, role) {
    const db = getDb();
    const existing = await this.getMembership(workspaceId, userId);
    if (existing) {
      const [updated] = await db
        .update(workspaceMembers)
        .set({ role })
        .where(eq(workspaceMembers.id, existing.id))
        .returning();
      return updated;
    }
    const [inserted] = await db
      .insert(workspaceMembers)
      .values({ workspaceId, userId, role })
      .returning();
    return inserted;
  },

  async findUserByEmail(email) {
    const db = getDb();
    const rows = await db
      .select({ id: users.id, email: users.email, name: users.name })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    return rows[0] ?? null;
  },

  async updateMetadata(id, fields) {
    const db = getDb();
    const [updated] = await db
      .update(workspaces)
      .set({ ...fields, updatedAt: new Date() })
      .where(eq(workspaces.id, id))
      .returning();
    return updated ?? null;
  },

  async persistGraphSnapshot(id, graphJson) {
    const db = getDb();
    const [updated] = await db
      .update(workspaces)
      .set({
        graphJson,
        version: sql`${workspaces.version} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(workspaces.id, id))
      .returning();
    return updated ?? null;
  },

  async createSnapshot({ workspaceId, version, label, graphJson, createdBy }) {
    const db = getDb();
    const [snap] = await db
      .insert(architectureSnapshots)
      .values({ workspaceId, version, label, graphJson, createdBy })
      .returning();
    return snap;
  },

  async listSnapshots(workspaceId) {
    const db = getDb();
    return db
      .select({
        id: architectureSnapshots.id,
        workspaceId: architectureSnapshots.workspaceId,
        version: architectureSnapshots.version,
        label: architectureSnapshots.label,
        createdBy: architectureSnapshots.createdBy,
        createdAt: architectureSnapshots.createdAt,
      })
      .from(architectureSnapshots)
      .where(eq(architectureSnapshots.workspaceId, workspaceId))
      .orderBy(desc(architectureSnapshots.version))
      .limit(30);
  },

  async findSnapshotById(workspaceId, snapshotId) {
    const db = getDb();
    const rows = await db
      .select()
      .from(architectureSnapshots)
      .where(
        and(
          eq(architectureSnapshots.workspaceId, workspaceId),
          eq(architectureSnapshots.id, snapshotId)
        )
      )
      .limit(1);
    return rows[0] ?? null;
  },

  async deleteWorkspace(id) {
    const db = getDb();
    await db.delete(workspaces).where(eq(workspaces.id, id));
  },
};
