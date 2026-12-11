import { env } from '../../config/env.js';
import { asyncHandler } from '../../middleware/errorHandler.js';
import { authService } from './auth.service.js';
import { registerSchema, loginSchema } from './auth.validation.js';
import { authRepository } from './auth.repository.js';
import { workspaceService } from '../workspace/workspace.service.js';

const REFRESH_COOKIE_NAME = 'archsync_refresh';

function setRefreshCookie(res, refreshToken) {
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/api/auth',
    maxAge: env.JWT_REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000,
  });
}

function clearRefreshCookie(res) {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/api/auth',
  });
}

export const authController = {
  register: asyncHandler(async (req, res) => {
    const input = registerSchema.parse(req.body);
    const { user, accessToken, refreshToken } = await authService.register(input);
    setRefreshCookie(res, refreshToken);
    res.status(201).json({ user, accessToken });
  }),

  login: asyncHandler(async (req, res) => {
    const input = loginSchema.parse(req.body);
    const { user, accessToken, refreshToken } = await authService.login(input);
    setRefreshCookie(res, refreshToken);
    res.status(200).json({ user, accessToken });
  }),

  demo: asyncHandler(async (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name : 'Architect';
    const { user, accessToken, refreshToken } = await authService.createDemoSession(name);
    setRefreshCookie(res, refreshToken);

    if (req.query?.bootstrap === '1') {
      const workspaces = await workspaceService.listWorkspaces(user.id);
      const targetId = typeof req.query.workspace === 'string' && req.query.workspace
        ? req.query.workspace
        : workspaces?.[0]?.id;
      const activeWorkspace = targetId
        ? await workspaceService.getWorkspace(targetId, user.id).catch(() => null)
        : null;
      return res.status(201).json({ user, accessToken, workspaces, activeWorkspace });
    }

    res.status(201).json({ user, accessToken });
  }),

  refresh: asyncHandler(async (req, res) => {
    const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
    const { user, accessToken, refreshToken } = await authService.rotateRefreshToken(rawRefreshToken);
    setRefreshCookie(res, refreshToken);

    if (req.query?.bootstrap === '1') {
      const workspaces = await workspaceService.listWorkspaces(user.id);
      const targetId = typeof req.query.workspace === 'string' && req.query.workspace
        ? req.query.workspace
        : workspaces?.[0]?.id;
      const activeWorkspace = targetId
        ? await workspaceService.getWorkspace(targetId, user.id).catch(() => null)
        : null;
      return res.status(200).json({ user, accessToken, workspaces, activeWorkspace });
    }

    res.status(200).json({ user, accessToken });
  }),

  logout: asyncHandler(async (req, res) => {
    const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
    await authService.logout(rawRefreshToken);
    clearRefreshCookie(res);
    res.status(204).send();
  }),

  me: asyncHandler(async (req, res) => {
    const user = await authRepository.findUserById(req.user.id);
    res.status(200).json({ user: user || req.user });
  }),
};
