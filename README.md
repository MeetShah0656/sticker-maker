# Yash Marble Sticker Maker

A browser app for Yash Marble & Sanitary to design rounded-rectangle product stickers and pack them onto A4 paper with as little waste as possible.

**Live:** https://meetshah0656.github.io/sticker-maker/

## Features

- **Import from a spreadsheet**: Excel (.xlsx), CSV or OpenDocument (.ods), or cells pasted from Excel / Google Sheets. Columns are recognised by their headings (Name, Brand, MRP, Breakdown, Code, Size, Surface, Color, Qty) and can be corrected before importing. Every row becomes a product.
- **Brand logo library**: upload all brand logos at once and name each as the brand appears in your sheet. Products are matched to logos by brand name automatically, even with small spelling differences, or you can pick a logo for any product by hand.
- **Many products**: edit, duplicate or delete products; set copies per product or print a full page of each.
- **Yash logo on every sticker**: fixed in the top-left corner. A white-lettered version is used automatically on dark sticker colours.
- **Form with lockable fields**: Brand logo (top right), Name, MRP, Price breakdown, Code, Size, Surface and Color. Untick a field to lock it and leave it off the sticker.
- **Clear text hierarchy**: every field stays on one line and its font shrinks automatically to fit.
- **Price breakdown**: add or remove any number of values. They appear faded under the MRP as `1,000 + 250`.
- **Live A4 preview**: tries upright, rotated and mixed layouts and picks the one that fits the most stickers. Shows stickers per page, sheet usage and wastage.
- **Colours from the logo**: extracts the main colours of the Yash logo or an uploaded brand logo and suggests sticker colour themes, with a text contrast check.
- **Output**: print or save as PDF at exact A4 size, download SVG or a 300 dpi PNG, download all pages as one A4 PDF, or download a single sticker as a PDF at its exact size.

## Run locally

No build step or dependencies. Open `index.html` in a browser.

The Yash logo lives in `assets/` and is embedded in `logo.js` so it also works offline and in exported files. Spreadsheets are read in the browser by `sheets.js`; nothing is uploaded anywhere. Products and logos are saved in the browser (IndexedDB).

Old `.xls` files can't be read: save them as `.xlsx` or `.csv` first.

When printing, set the scale to 100% ("Actual size") so stickers come out at the sizes you entered.
