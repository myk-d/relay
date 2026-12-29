# Extra: visual

For building, reviewing or checking screens and components. The project's design system, tokens and existing components come first; these rules fill only what it leaves open.

Shape and spacing
- Corner radius scales with the component's size; components of one type share one radius. Inner radius = outer radius minus the gap between them, never below 0. Not every button and tag is a pill.
- Spacing from the scale 4, 8, 12, 16, 24, 32, 48 px; space inside a group is smaller than space between groups.
- Text never crowds an edge; no large empty area without a purpose.

Layout and hierarchy
- Headings, body text, icons and buttons sit on one grid. Icons share one style, stroke weight and gap to their text.
- Menu levels show through indentation.
- Cards are not all the same size and weight; each section has one focal point, and not everything is bold.
- Secondary text is muted but readable: contrast at least 4.5:1.
- Key numbers stand out and align the same way (tabular figures).

Color and decoration
- No blue-purple gradients or glows by default; no colored background behind every icon.
- No card inside a card, no border that repeats an edge already there; shadows soft and subtle.
- State is never shown by color alone: add text or an icon.

Product identity
- The style follows what the product is for and who uses it, not a generic template.
- No invented data or features: placeholders are marked as such.
- Branding, type and interaction patterns stay the same across screens.

Check before delivery (qa, or whoever checks the item)
1. With a browser tool in the session: start the app (or its component preview) on a local address, open the changed screens, screenshot them at 375, 768 and 1440 px wide. Stop only what you started.
2. Go through: radius, spacing, alignment, focal points, decoration, density, color and contrast, responsiveness, product identity.
3. Each miss is a finding with the screen, the width and the fix; after the fix, new screenshots of that screen.
4. Report what was checked at which widths and what was fixed. No browser tool → say so plainly, turn the list into numbered manual steps, and never write that the visual check passed.
