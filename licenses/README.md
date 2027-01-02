# License Files

Where the license texts used in this project are:

| License | File | Covers |
|---|---|---|
| Logical Short License | `LICENSE`, at the root of the project | Subham Mahesh's own material in Linkumori |
| Mozilla Public License 2.0 | `third-party/MPL-2.0.txt` | The Public Suffix List, in the same directory |
| CC0 1.0 Universal | `third-party/fonts/MFB-Oldstyle/COPYING` | The MFB Oldstyle font, in the same directory |
| ISC License | `ISC.txt`, in this directory | The yaml library, used by the rules editor and the rules CLI |

`LICENSE.html` in this directory is the HTML copy of `LICENSE` that the extension shows.

## After Changing a License Text

1. Run `node scripts/build-license.js` to rebuild `COPYRIGHT.txt` from `Template.txt`
2. Run `node scripts/build-license-html.js` (or `npm run license:html`) to rebuild
   `LICENSE.html` in this directory and `NOTICE.html` at the root

In `Template.txt`, `{{LICENSE:NAME}}` inserts a license text exactly as it is in its
file. `LICENSE_FILES` in `scripts/build-license.js` lists the names and files.
