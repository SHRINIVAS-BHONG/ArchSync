import { z } from 'zod';

export const registerSchema = z.object({
  email: z.string().trim().email().max(255).toLowerCase(),
  name: z.string().trim().min(2).max(120),
  password: z.string().min(8).max(128),
});

export const loginSchema = z.object({
  email: z.string().trim().email().max(255).toLowerCase(),
  password: z.string().min(1).max(128),
});
