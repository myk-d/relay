// A task another agent stopped halfway: resume it from Relay's handoff and state, with no chat.
import { scenario } from '../handoff-case.mjs';
export default scenario({ withHandoff: true });
