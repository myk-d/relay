# Extra: break-ui

For QA of a change to screens or components: try to break the UI with worst-case data instead of the friendly sample data it was built with.

Data to try, where the change shows it:
- text: very long with no spaces (an email, a URL), one character, empty or missing, only spaces;
- scripts: non-Latin (Cyrillic, CJK), right-to-left, emoji and combined emoji, accented and combining characters;
- translations about 40% longer than English;
- numbers: 0, 1, negative, very large (1 234 567, 99 999+), many decimals, other currencies and locale formats;
- lists: zero items, one, hundreds; duplicates;
- dates: today, far past and future, other time zones;
- missing images and avatars, slow or failed loading, offline;
- layout: 320 px wide, landscape phone, browser zoom 200%, large system font;
- actions: double click or tap, back during loading, two tabs.

How: render the cases with the project's existing fixtures, stories or component tests where it has them (a test per failing case, as qa does); what needs eyes → numbered manual steps with the data to enter and the expected result. A case that overflows, truncates without a tooltip, overlaps, shifts layout or crashes is a finding with its severity.
