# Sticker Maker

A browser app for designing rounded-rectangle product stickers and packing them onto A4 paper with as little waste as possible.

**Live:** https://meetshah0656.github.io/sticker-maker/

## Features

- **Form with lockable fields**: Shop logo (top left), Brand logo (top right), Name, MRP, Price breakdown, Code, Size, Surface and Color. Untick a field to lock it and leave it off the sticker.
- **Clear text hierarchy**: every field stays on one line and its font shrinks automatically to fit.
- **Price breakdown**: add or remove any number of values. They appear faded under the MRP as `1,000 + 250`.
- **Live A4 preview**: tries upright, rotated and mixed layouts and picks the one that fits the most stickers. Shows stickers per page, sheet usage and wastage.
- **Colours from the logo**: extracts the main colours of the uploaded logo and suggests sticker colour themes, with a text contrast check.
- **Output**: print or save as PDF at exact A4 size, download SVG or a 300 dpi PNG, or download a single sticker as a PDF at its exact size.

## Run locally

No build step or dependencies. Open `index.html` in a browser.

When printing, set the scale to 100% ("Actual size") so stickers come out at the sizes you entered.
