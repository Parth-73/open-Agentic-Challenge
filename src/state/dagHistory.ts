import type { AgentDagSpec } from "../types/dag";

export const MAX_UNDO_ENTRIES = 20;

export interface DagHistoryState {
  present: AgentDagSpec;
  past: AgentDagSpec[];
  future: AgentDagSpec[];
}

export type DagHistoryAction =
  | { type: "replace"; dag: AgentDagSpec }
  | { type: "update"; updater: (prev: AgentDagSpec) => AgentDagSpec }
  | { type: "commit"; updater: (prev: AgentDagSpec) => AgentDagSpec }
  | { type: "undo" }
  | { type: "redo" };

/**
 * Pure reducer for the active DAG with bounded undo/redo history.
 * - `replace` / `update`: mutate without history (drag, run status, imports).
 * - `commit`: user edit that can be undone.
 */
export function dagHistoryReducer(
  state: DagHistoryState,
  action: DagHistoryAction
): DagHistoryState {
  switch (action.type) {
    case "replace":
      return { present: action.dag, past: [], future: [] };
    case "update":
      return { ...state, present: action.updater(state.present) };
    case "commit": {
      const next = action.updater(state.present);
      if (next === state.present) return state;
      return {
        present: next,
        past: [...state.past, state.present].slice(-MAX_UNDO_ENTRIES),
        future: [],
      };
    }
    case "undo": {
      if (state.past.length === 0) return state;
      const previous = state.past[state.past.length - 1];
      return {
        present: previous,
        past: state.past.slice(0, -1),
        future: [state.present, ...state.future],
      };
    }
    case "redo": {
      if (state.future.length === 0) return state;
      const next = state.future[0];
      return {
        present: next,
        past: [...state.past, state.present].slice(-MAX_UNDO_ENTRIES),
        future: state.future.slice(1),
      };
    }
    default:
      return state;
  }
}
