import { asyncHandler } from '../../middleware/errorHandler.js';
import { runSimulationSchema } from './simulation.validation.js';
import { simulationService } from './simulation.service.js';
import { simulationWorkerPool } from './workerPool.js';

export const simulationController = {
  run: asyncHandler(async (req, res) => {
    const input = runSimulationSchema.parse(req.body);
    const result = await simulationService.runSimulation({
      userId: req.user.id,
      workspaceId: input.workspaceId,
      graph: input.graph,
      options: input.options,
    });
    res.status(200).json(result);
  }),

  poolStats: asyncHandler(async (_req, res) => {
    res.status(200).json({ pool: simulationWorkerPool.getStats() });
  }),
};
