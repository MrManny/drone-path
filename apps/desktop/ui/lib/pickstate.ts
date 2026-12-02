import { INITIAL_PREPARE_PROGRESS } from 'drone-path-engine/plan';
import type { PrepareProgress } from 'drone-path-engine/plan';
import type { StructuredError } from '../../shared/errors.js';

export type PickState =
  | { kind: 'idle' }
  | { kind: 'picking' }
  | { kind: 'preparing'; progress: PrepareProgress }
  | { kind: 'ready' }
  | { kind: 'canceled' }
  | { kind: 'error'; error: StructuredError };

export type PickEvent =
  | { type: 'pick' }
  | { type: 'preparing' }
  | { type: 'progress'; progress: PrepareProgress }
  | { type: 'picked' }
  | { type: 'canceled' }
  | { type: 'failed'; error: StructuredError }
  | { type: 'dismiss' }
  | { type: 'reset' };

export function pickReducer(state: PickState, event: PickEvent): PickState {
  switch (event.type) {
    case 'pick':
      return state.kind === 'picking' || state.kind === 'preparing' ? state : { kind: 'picking' };
    case 'preparing':
      return state.kind === 'picking'
        ? { kind: 'preparing', progress: INITIAL_PREPARE_PROGRESS }
        : state;
    case 'progress':
      return state.kind === 'preparing' ? { kind: 'preparing', progress: event.progress } : state;
    case 'picked':
      return { kind: 'ready' };
    case 'canceled':
      return { kind: 'canceled' };
    case 'failed':
      return { kind: 'error', error: event.error };
    case 'dismiss':
      return state.kind === 'error' || state.kind === 'canceled' ? { kind: 'idle' } : state;
    case 'reset':
      return { kind: 'idle' };
  }
}
