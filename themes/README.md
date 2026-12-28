# Add a theme

A theme is one small file of colours. No CSS, no code to learn.

## The easy way

1. In Obsidian: Settings → Seen & Noted → "Colours" → "My colours". Choose your colours, in light and in dark.
2. Fix the warnings, if there are any: they are the ones the test looks for.
3. Click "Copy my theme". You have the whole file.
4. Save it here as `themes/your-theme.json`. Lowercase letters, digits and dashes only.
5. In `themes/index.ts`, add the `import` line and the line in `THEMES`, like the others.
6. Open a pull request, with a screenshot in light and in dark if you can.

## The colours

| Name | Where |
| --- | --- |
| `background` | behind everything and the picture of the year in review |
| `cards` | cards, boxes and buttons |
| `text` | titles and text |
| `muted` | dates, years, small text |
| `accent` | main buttons, links, active tab |
| `stars` | ratings |
| `charts` | bars and progress |

All of them are needed, for `light` and for `dark`, written like `#1a2b3c`. `name` needs at least `en`; `fr` is welcome.

## What the test checks

`npm install`, then `npm test`. Each file must be complete and listed in `index.ts` and people must be able to read it:

- `text` on `background` and `cards`: contrast of 7 or more
- `muted` and `accent` on `background` and `cards`: 4.5 or more
- `stars` and `charts` on `background` and `cards`: 3 or more

The message says which colour is wrong and by how much.
