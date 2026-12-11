import { useEffect } from 'react';
import { useArchStore } from '../store/useArchStore.js';
import { spatialStore } from '../engine/spatialStore.js';

export function useKeyboardShortcuts({ onRunSimulation, onFitView }) {
  useEffect(() => {
    function handleKeyDown(e) {
      const target = e.target;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      const mod = e.ctrlKey || e.metaKey;

      // Ctrl+K / Cmd+K always toggles Command Palette
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const open = useArchStore.getState().commandPaletteOpen;
        useArchStore.getState().setCommandPaletteOpen(!open);
        return;
      }

      // Ctrl+I / Cmd+I toggles AI Architect Prompt Dock
      if (mod && e.key.toLowerCase() === 'i') {
        e.preventDefault();
        const open = useArchStore.getState().aiPromptOpen;
        useArchStore.getState().setAiPromptOpen(!open);
        return;
      }

      if (isInput) return;

      // Undo: Ctrl+Z / Cmd+Z
      if (mod && !e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        useArchStore.getState().undo();
        return;
      }

      // Redo: Ctrl+Y or Ctrl+Shift+Z
      if ((mod && e.key.toLowerCase() === 'y') || (mod && e.shiftKey && e.key.toLowerCase() === 'z')) {
        e.preventDefault();
        useArchStore.getState().redo();
        return;
      }

      // Run Simulation: Ctrl+Enter or Space+Enter / Shift+S
      if (mod && e.key === 'Enter') {
        e.preventDefault();
        onRunSimulation?.();
        return;
      }

      // Fit view: F or Ctrl+0
      if ((mod && e.key === '0') || (!mod && e.key.toLowerCase() === 'f')) {
        e.preventDefault();
        onFitView?.();
        return;
      }

      // Zoom In / Out: Ctrl+= / Ctrl+- (always prevent browser page zoom) or plain + / -
      if ((mod || !mod) && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        spatialStore.zoomByStep(1.22);
        return;
      }

      if ((mod || !mod) && (e.key === '-' || e.key === '_')) {
        e.preventDefault();
        spatialStore.zoomByStep(0.82);
        return;
      }

      // Delete selected node or edge
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const state = useArchStore.getState();
        if (state.selectedNodeId) {
          e.preventDefault();
          state.deleteNode(state.selectedNodeId);
        } else if (state.selectedEdgeId) {
          e.preventDefault();
          state.deleteEdge(state.selectedEdgeId);
        }
        return;
      }

      if (e.key === 'Escape') {
        const state = useArchStore.getState();
        if (state.commandPaletteOpen) state.setCommandPaletteOpen(false);
        else if (state.connectFromNodeId) state.setConnectFromNodeId(null);
        else if (state.selectedNodeId || state.selectedEdgeId) {
          state.setSelectedNodeId(null);
          state.setSelectedEdgeId(null);
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onFitView, onRunSimulation]);
}
