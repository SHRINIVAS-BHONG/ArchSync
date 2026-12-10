import { useEffect, useRef } from 'react';

/**
 * Topological Keyboard Traversal (Microsoft Inclusive Design / WCAG standard).
 * - ArrowRight / ArrowLeft: navigate downstream/upstream along connected edges
 * - ArrowUp / ArrowDown: cycle sibling nodes in the same architectural column (within 80px X)
 * - F: fit graph inside unobstructed canvas box
 * - Space: toggle traffic simulation (only when not dragging/panning)
 * - Escape: clear selection
 */
export function useCanvasKeyboardNav({
  nodes,
  edges,
  selectedNodeId,
  setSelectedNodeId,
  onFitView,
  onToggleSimulate,
  isPanHoldActiveRef,
}) {
  const latestRef = useRef({
    nodes,
    edges,
    selectedNodeId,
    setSelectedNodeId,
    onFitView,
    onToggleSimulate,
    isPanHoldActiveRef,
  });
  latestRef.current = {
    nodes,
    edges,
    selectedNodeId,
    setSelectedNodeId,
    onFitView,
    onToggleSimulate,
    isPanHoldActiveRef,
  };

  useEffect(() => {
    const normalizeMap = (input) => {
      if (!input) return {};
      if (Array.isArray(input)) {
        return Object.fromEntries(input.map((n) => [n.id, n]));
      }
      return input;
    };

    const handleKeyDown = (e) => {
      const target = document.activeElement;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const {
        nodes: curNodes,
        edges: curEdges,
        selectedNodeId: curSelectedId,
        setSelectedNodeId: selectNode,
        onFitView: fitFn,
      } = latestRef.current;

      if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        fitFn?.();
        return;
      }

      if (e.code === 'Space') {
        return;
      }

      if (e.key === 'Escape') {
        selectNode(null);
        return;
      }

      if (!['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
        return;
      }

      e.preventDefault();
      const nodesMap = normalizeMap(curNodes);
      const nodeList = Object.values(nodesMap);
      if (nodeList.length === 0) return;

      if (!curSelectedId || !nodesMap[curSelectedId]) {
        const entryNode = [...nodeList].sort((a, b) => a.x - b.x)[0];
        latestRef.current.selectedNodeId = entryNode.id;
        selectNode(entryNode.id);
        return;
      }

      const edgeList = Array.isArray(curEdges) ? curEdges : Object.values(curEdges || {});

      if (e.key === 'ArrowRight') {
        const targets = edgeList
          .filter((edge) => edge.source === curSelectedId && nodesMap[edge.target])
          .map((edge) => nodesMap[edge.target])
          .sort((a, b) => a.y - b.y);
        if (targets.length > 0) {
          latestRef.current.selectedNodeId = targets[0].id;
          selectNode(targets[0].id);
        }
      } else if (e.key === 'ArrowLeft') {
        const sources = edgeList
          .filter((edge) => edge.target === curSelectedId && nodesMap[edge.source])
          .map((edge) => nodesMap[edge.source])
          .sort((a, b) => a.y - b.y);
        if (sources.length > 0) {
          latestRef.current.selectedNodeId = sources[0].id;
          selectNode(sources[0].id);
        }
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const curr = nodesMap[curSelectedId];
        const siblings = nodeList
          .filter((n) => Math.abs(n.x - curr.x) < 80)
          .sort((a, b) => a.y - b.y);

        if (siblings.length > 1) {
          const idx = siblings.findIndex((n) => n.id === curSelectedId);
          const step = e.key === 'ArrowDown' ? 1 : -1;
          const nextIdx = (idx + step + siblings.length) % siblings.length;
          latestRef.current.selectedNodeId = siblings[nextIdx].id;
          selectNode(siblings[nextIdx].id);
        }
      }
    };

    const handleKeyUp = (e) => {
      const target = document.activeElement;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (e.code === 'Space' && !latestRef.current.isPanHoldActiveRef?.current) {
        if (target?.tagName === 'BUTTON') return;
        e.preventDefault();
        latestRef.current.onToggleSimulate?.();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, []);
}
