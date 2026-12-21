# Extra: motion

For a change that animates or has gestures (drag, swipe, sheets, drawers, transitions between views).

**Should it move?** Motion explains a change: where something came from, where it went, what it is connected to. Don't animate actions repeated many times a minute (keyboard shortcuts, list typing, toggles in a form), functional data (numbers, charts updating live) or decoration with no meaning.

**Values.**
- UI transitions 150–300 ms; small elements faster than large; exits about 20% faster than entries.
- Entering: ease-out (fast start). Leaving: ease-in. Never linear for movement.
- Gestures: springs, not fixed durations; the element follows the finger 1:1 while dragging; on release use the velocity (a fast flick dismisses even if not past half); past an edge, resist (rubber-band) instead of stopping dead.
- Interruptible: a new action starts from the element's current position and speed, never jumps to the start or waits for the old animation to end.
- Animate `transform` and `opacity` only; no `width`, `height`, `top`, `left`.
- `prefers-reduced-motion: reduce` → fades or no motion, same end state.

**Check:** trigger each animation twice quickly and mid-way; nothing jumps, restarts or blocks input.
