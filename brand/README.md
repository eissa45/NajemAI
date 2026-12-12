# Najem AI logo

The approved logo, traced from the owner's master artwork (`reference.jpg`, 2026-12-12).
`dist/` holds the files to use everywhere: SVG (vector outlines) and 2048 px PNG of the primary,
dark-background, horizontal and monogram versions, the app icon, and the favicons.

- Monogram: traced from the reference with potrace (`mono.py`); not redrawn.
- «Najem AI»: Playfair Display 600 as outlines; a gold star replaces the dot of «j».
- «نجم للذكاء الاصطناعي»: IBM Plex Sans Arabic Bold as outlines; a gold star replaces the dot of «ن».
- The star above the N is champagne gold (#C8A56A), on the owner's instruction; on the site it twinkles.
- `compose.py` builds the SVGs, `export.sh` the PNGs and favicons, `tsx.py` the site's
  `frontend/src/components/branding/logoPaths.ts`. Change the logo only by re-running them.
