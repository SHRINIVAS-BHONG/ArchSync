import crypto from 'node:crypto';
import { promisify } from 'node:util';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { AppError } from '../../middleware/errorHandler.js';
import { authRepository } from './auth.repository.js';

const scryptAsync = promisify(crypto.scrypt);

const AVATAR_PALETTE = [
  '#38bdf8',
  '#a78bfa',
  '#34d399',
  '#fbbf24',
  '#f472b6',
  '#fb7185',
  '#22d3ee',
];

function pickAvatarColor(seed) {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scryptAsync(password, salt, 64);
  return `${salt}:${derived.toString('hex')}`;
}

async function verifyPassword(password, storedHash) {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derived = await scryptAsync(password, salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function signAccessToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      name: user.name,
      avatarColor: user.avatarColor,
    },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.JWT_ACCESS_TTL }
  );
}

async function issueTokenPair(user, familyId = crypto.randomUUID()) {
  const accessToken = signAccessToken(user);
  const rawRefreshToken = jwt.sign(
    { sub: user.id, familyId, jti: crypto.randomUUID() },
    env.JWT_REFRESH_SECRET,
    { expiresIn: `${env.JWT_REFRESH_TTL_DAYS}d` }
  );

  const expiresAt = new Date(Date.now() + env.JWT_REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000);
  await authRepository.createRefreshToken({
    userId: user.id,
    tokenHash: hashToken(rawRefreshToken),
    familyId,
    expiresAt,
  });

  return { accessToken, refreshToken: rawRefreshToken };
}

export const authService = {
  async register({ email, name, password }) {
    const existing = await authRepository.findUserByEmail(email);
    if (existing) {
      throw new AppError('An account with this email already exists', 409, 'EMAIL_EXISTS');
    }
    const passwordHash = await hashPassword(password);
    const avatarColor = pickAvatarColor(email);
    const user = await authRepository.createUser({ email, name, passwordHash, avatarColor });
    const tokens = await issueTokenPair(user);
    return { user, ...tokens };
  },

  async login({ email, password }) {
    const userRecord = await authRepository.findUserByEmail(email);
    if (!userRecord) {
      throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }
    const valid = await verifyPassword(password, userRecord.passwordHash);
    if (!valid) {
      throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }
    const user = {
      id: userRecord.id,
      email: userRecord.email,
      name: userRecord.name,
      avatarColor: userRecord.avatarColor,
      createdAt: userRecord.createdAt,
    };
    const tokens = await issueTokenPair(user);
    return { user, ...tokens };
  },

  /**
   * Issues an instant authenticated demo session so visitors/reviewers can collaborate immediately.
   */
  async createDemoSession(displayName = 'Architect') {
    const suffix = crypto.randomBytes(3).toString('hex');
    const safeName = (displayName || 'Architect').trim().slice(0, 40) || 'Architect';
    const email = `demo-${suffix}@archsync.local`;
    const passwordHash = await hashPassword(crypto.randomBytes(16).toString('hex'));
    const avatarColor = pickAvatarColor(email);
    const user = await authRepository.createUser({
      email,
      name: `${safeName} (${suffix.slice(0, 3)})`,
      passwordHash,
      avatarColor,
    });
    const tokens = await issueTokenPair(user);
    return { user, ...tokens };
  },

  /**
   * Refresh token rotation with reuse detection:
   * If a revoked token is presented, revoke the entire token family immediately.
   */
  async rotateRefreshToken(rawRefreshToken) {
    if (!rawRefreshToken) {
      throw new AppError('Missing refresh token', 401, 'MISSING_REFRESH_TOKEN');
    }

    let decoded;
    try {
      decoded = jwt.verify(rawRefreshToken, env.JWT_REFRESH_SECRET);
    } catch {
      throw new AppError('Invalid or expired refresh token', 401, 'INVALID_REFRESH_TOKEN');
    }

    const tokenHash = hashToken(rawRefreshToken);
    const record = await authRepository.findRefreshTokenByHash(tokenHash);
    if (!record) {
      throw new AppError('Refresh token not recognized', 401, 'INVALID_REFRESH_TOKEN');
    }

    if (record.revokedAt) {
      // Security breach / replay detected: revoke entire rotation family
      logger.warn({ userId: record.userId, familyId: record.familyId }, 'Refresh token reuse detected! Revoking token family.');
      await authRepository.revokeRefreshTokenFamily(record.familyId);
      throw new AppError('Refresh token reuse detected. Please log in again.', 401, 'TOKEN_REUSE_DETECTED');
    }

    if (new Date(record.expiresAt) < new Date()) {
      throw new AppError('Refresh token expired', 401, 'REFRESH_TOKEN_EXPIRED');
    }

    const user = await authRepository.findUserById(decoded.sub);
    if (!user) {
      throw new AppError('User no longer exists', 401, 'USER_NOT_FOUND');
    }

    // Revoke old token and issue replacement within same family
    await authRepository.revokeRefreshTokenById(record.id);
    const tokens = await issueTokenPair(user, record.familyId);
    return { user, ...tokens };
  },

  async logout(rawRefreshToken) {
    if (!rawRefreshToken) return;
    const record = await authRepository.findRefreshTokenByHash(hashToken(rawRefreshToken));
    if (record) {
      await authRepository.revokeRefreshTokenFamily(record.familyId);
    }
  },
};
