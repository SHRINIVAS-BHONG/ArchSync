import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AppError } from './errorHandler.js';

export function verifyAccessToken(token) {
  try {
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET);
    return {
      id: payload.sub,
      email: payload.email,
      name: payload.name,
      avatarColor: payload.avatarColor,
    };
  } catch {
    return null;
  }
}

export function authGuard(req, _res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return next(new AppError('Authentication required', 401, 'UNAUTHORIZED'));
  }
  const token = header.slice(7).trim();
  const user = verifyAccessToken(token);
  if (!user) {
    return next(new AppError('Invalid or expired access token', 401, 'TOKEN_INVALID'));
  }
  req.user = user;
  next();
}

export function optionalAuth(req, _res, next) {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const user = verifyAccessToken(header.slice(7).trim());
    if (user) req.user = user;
  }
  next();
}
