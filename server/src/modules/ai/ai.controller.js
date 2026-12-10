import { z } from 'zod';
import { asyncHandler } from '../../middleware/errorHandler.js';
import { graphSchema } from '../workspace/workspace.validation.js';
import { interpretAiPrompt, computeGhostRemediation } from './ai.service.js';

const architectPromptSchema = z.object({
  prompt: z.string().trim().min(2).max(20000),
});

const remediateSchema = z.object({
  graph: graphSchema,
  options: z
    .object({
      trafficMultiplier: z.number().min(0.1).max(20).optional().default(1.0),
      chaosNodeId: z.string().nullable().optional().default(null),
    })
    .optional()
    .default({}),
});

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export const aiController = {
  /**
   * Streams AI-generated architecture nodes & edges via Server-Sent Events (SSE)
   * so components animate onto the canvas one by one with layered DAG placement.
   */
  architectStream: asyncHandler(async (req, res) => {
    const { prompt } = architectPromptSchema.parse(req.body);
    const plan = interpretAiPrompt(prompt);

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const writeEvent = (event, data) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    if (plan.mode === 'chaos') {
      writeEvent('chaos', plan);
      writeEvent('done', { mode: 'chaos' });
      return res.end();
    }

    writeEvent('meta', { mode: 'architecture', title: plan.title, totalNodes: plan.graph.nodes.length });

    for (const node of plan.graph.nodes) {
      writeEvent('node', { node });
      await sleep(75);
    }

    for (const edge of plan.graph.edges) {
      writeEvent('edge', { edge });
      await sleep(35);
    }

    writeEvent('done', { mode: 'architecture', graph: plan.graph });
    return res.end();
  }),

  remediate: asyncHandler(async (req, res) => {
    const input = remediateSchema.parse(req.body);
    const plan = await computeGhostRemediation(input);
    res.status(200).json(plan);
  }),
};
