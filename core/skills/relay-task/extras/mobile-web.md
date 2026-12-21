# Extra: mobile-web

For review of a web app used on phones (including PWAs): the details that make it feel installed rather than like a page in a browser.

- Viewport meta with `width=device-width, initial-scale=1`; full-height layouts use `100dvh` (or `svh`), not `100vh`.
- Inputs at least 16 px font, or iOS zooms the page on focus; right `type` / `inputmode` / `autocomplete` for the keyboard.
- Touch targets at least 44 × 44 px with space between; hover effects only under `@media (hover: hover)`, so taps don't leave elements stuck in hover.
- No grey tap flash (`-webkit-tap-highlight-color`) where the app shows its own pressed state; pressed state appears at once.
- Safe areas: `env(safe-area-inset-*)` for fixed headers, bars and sheets; `viewport-fit=cover` when the app draws under the notch.
- Scroll: `overscroll-behavior` on inner scroll areas and modals so the page behind doesn't move; passive touch listeners.
- No layout shift: width and height (or aspect ratio) on images and embeds, space reserved for content that loads late, `font-display` with a close fallback, tabular numbers for values that change.
- PWA: manifest with name, icons (192 and 512, maskable), `theme_color`, `display: standalone`; the app works when launched from the home screen and after a reload offline if it promises to.

Each miss is a finding with the file and the fix.
