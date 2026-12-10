import { z } from 'zod';
import { graphSchema } from '../workspace/workspace.validation.js';

export const runSimulationSchema = z.object({
  workspaceId: z.string().uuid().optional(),
  graph: graphSchema.optional(),
  options: z
    .object({
      trafficMultiplier: z.number().min(0.1).max(20).optional().default(1.0),
      tickCount: z.number().int().min(8).max(48).optional().default(20),
      sampleRequests: z.number().int().min(100).max(1000).optional().default(400),
      chaosNodeId: z.string().max(128).nullable().optional().default(null),
      seed: z.number().int().optional(),
    })
    .optional()
    .default({}),
});
