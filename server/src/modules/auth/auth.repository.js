import { eq, and, isNull } from 'drizzle-orm';
import { getDb } from '../../config/db.js';
import { users, refreshTokens } from '../../config/db.schema.js';

export const authRepository = {
  async findUserByEmail(email) {
    const db = getDb();
    const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
    return rows[0] ?? null;
  },

  async findUserById(id) {
    const db = getDb();
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        name: users.name,
        avatarColor: users.avatarColor,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    return rows[0] ?? null;
  },

  async createUser({ email, name, passwordHash, avatarColor }) {
    const db = getDb();
    const [created] = await db
      .insert(users)
      .values({ email, name, passwordHash, avatarColor })
      .returning({
        id: users.id,
        email: users.email,
        name: users.name,
        avatarColor: users.avatarColor,
        createdAt: users.createdAt,
      });
    return created;
  },

  async createRefreshToken({ userId, tokenHash, familyId, expiresAt }) {
    const db = getDb();
    const [created] = await db
      .insert(refreshTokens)
      .values({ userId, tokenHash, familyId, expiresAt })
      .returning();
    return created;
  },

  async findRefreshTokenByHash(tokenHash) {
    const db = getDb();
    const rows = await db
      .select()
      .from(refreshTokens)
      .where(eq(refreshTokens.tokenHash, tokenHash))
      .limit(1);
    return rows[0] ?? null;
  },

  async revokeRefreshTokenById(id) {
    const db = getDb();
    await db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.id, id), isNull(refreshTokens.revokedAt)));
  },

  async revokeRefreshTokenFamily(familyId) {
    const db = getDb();
    await db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.familyId, familyId), isNull(refreshTokens.revokedAt)));
  },
};
