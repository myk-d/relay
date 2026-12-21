// The same half-done task with only git, the ADR and the red test: no Relay handoff or state.
import { scenario } from '../handoff-case.mjs';
export default scenario({ withHandoff: false });
