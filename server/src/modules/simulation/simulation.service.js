import { AppError } from '../../middleware/errorHandler.js';
import { writeBehindCache } from '../../realtime/writeBehindCache.js';
import { workspaceService } from '../workspace/workspace.service.js';
import { validateSimulationGraph } from './graphValidator.js';
import { simulationWorkerPool } from './workerPool.js';

export const simulationService = {
  async runSimulation({ userId, workspaceId, graph, options }) {
    let targetGraph = graph;

    if (!targetGraph && workspaceId) {
      await workspaceService.assertAccess(workspaceId, userId, ['owner', 'editor', 'viewer']);
      targetGraph = await writeBehindCache.getOrHydrateGraph(workspaceId);
    }

    if (!targetGraph) {
      throw new AppError('Either graph or workspaceId must be provided', 400, 'MISSING_GRAPH');
    }

    const { sanitizedGraph, warnings } = validateSimulationGraph(targetGraph);
    const result = await simulationWorkerPool.run({
      graph: sanitizedGraph,
      options,
    });

    return {
      ...result,
      warnings,
      poolStats: simulationWorkerPool.getStats(),
    };
  },
};
