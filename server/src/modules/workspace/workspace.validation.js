import { z } from 'zod';

export const nodeSchema = z.object({
  id: z.string().min(1).max(128),
  type: z.enum([
    'client',
    'cdn',
    'load_balancer',
    'api_gateway',
    'microservice',
    'cache',
    'database',
    'queue',
  ]),
  label: z.string().min(1).max(120),
  x: z.number().finite(),
  y: z.number().finite(),
  config: z.record(z.any()).default({}),
});

export const edgeSchema = z.object({
  id: z.string().min(1).max(128),
  source: z.string().min(1).max(128),
  target: z.string().min(1).max(128),
  label: z.string().max(80).optional(),
  weight: z.number().positive().max(1000).optional(),
});

export const graphSchema = z.object({
  nodes: z.array(nodeSchema).max(2500),
  edges: z.array(edgeSchema).max(5000),
});

export const createWorkspaceSchema = z.object({
  name: z.string().trim().min(1).max(160),
  description: z.string().max(1000).optional().default(''),
  isPublic: z.boolean().optional().default(true),
  graphJson: graphSchema.optional(),
});

export const updateWorkspaceSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  description: z.string().max(1000).optional(),
  isPublic: z.boolean().optional(),
  graphJson: graphSchema.optional(),
});

export const createSnapshotSchema = z.object({
  label: z.string().trim().min(1).max(160),
});

export const addMemberSchema = z.object({
  email: z.string().trim().email(),
  role: z.enum(['editor', 'viewer']),
});
