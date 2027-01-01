import { sweepPair } from './spacing-check.mjs';
import { proposeWireMove } from './spacing-plan.mjs';

export function fitSweep(project,wire){
  return proposeWireMove(project,wire,'sweep',sweepPair);
}
