/**
 * O(1) Spatial Grid Hash Index (500px x 500px buckets).
 * Avoids scanning all nodes on every camera pan frame so 1,000+ node graphs
 * cull in constant time proportional only to visible screen cells.
 */

export const SPATIAL_CELL_SIZE = 500;

export class SpatialHashGrid {
  constructor(cellSize = SPATIAL_CELL_SIZE) {
    this.cellSize = cellSize;
    this.cells = new Map(); // Map<"cx:cy", Set<nodeId>>
    this.nodeCells = new Map(); // Map<nodeId, string[]>
  }

  _cellKey(cx, cy) {
    return `${cx}:${cy}`;
  }

  _getCoveredKeys(x, y, w, h) {
    const minCx = Math.floor(x / this.cellSize);
    const maxCx = Math.floor((x + w) / this.cellSize);
    const minCy = Math.floor(y / this.cellSize);
    const maxCy = Math.floor((y + h) / this.cellSize);
    const keys = [];
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        keys.push(this._cellKey(cx, cy));
      }
    }
    return keys;
  }

  clear() {
    this.cells.clear();
    this.nodeCells.clear();
  }

  insert(nodeId, x, y, w = 240, h = 98) {
    this.remove(nodeId);
    const keys = this._getCoveredKeys(x, y, w, h);
    this.nodeCells.set(nodeId, keys);
    for (const key of keys) {
      let bucket = this.cells.get(key);
      if (!bucket) {
        bucket = new Set();
        this.cells.set(key, bucket);
      }
      bucket.add(nodeId);
    }
  }

  remove(nodeId) {
    const existing = this.nodeCells.get(nodeId);
    if (!existing) return;
    for (const key of existing) {
      const bucket = this.cells.get(key);
      if (bucket) {
        bucket.delete(nodeId);
        if (bucket.size === 0) this.cells.delete(key);
      }
    }
    this.nodeCells.delete(nodeId);
  }

  updateNode(nodeId, x, y, w = 240, h = 98) {
    this.insert(nodeId, x, y, w, h);
  }

  rebuild(nodes, spatialPositions = null, w = 240, h = 98) {
    this.clear();
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      const pos = spatialPositions?.get(n.id);
      this.insert(n.id, pos ? pos.x : n.x, pos ? pos.y : n.y, w, h);
    }
  }

  /**
   * Queries only the 500x500 cells intersecting the visible world bounds.
   */
  queryBounds(bounds) {
    const minCx = Math.floor(bounds.left / this.cellSize);
    const maxCx = Math.floor(bounds.right / this.cellSize);
    const minCy = Math.floor(bounds.top / this.cellSize);
    const maxCy = Math.floor(bounds.bottom / this.cellSize);

    const candidateIds = new Set();
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const bucket = this.cells.get(this._cellKey(cx, cy));
        if (!bucket) continue;
        for (const id of bucket) {
          candidateIds.add(id);
        }
      }
    }
    return candidateIds;
  }
}
