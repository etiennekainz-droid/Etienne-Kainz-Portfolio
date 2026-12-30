# Etienne Kainz — Portfolio

The website of Etienne Kainz, Mechanical Engineering at TU Wien:
<https://etiennekainz.com>. Plain HTML, CSS and JavaScript. The only library is
three.js, for the 3D model on one page, and the site serves it itself.

## Pages

| File | What it is |
| --- | --- |
| `index.html` | Home: one screen, no scrolling. Name, photo, the four categories, e-mail. |
| `projects.html` | The projects, a picture and a name each, the countershaft first and large. |
| `night-light.html`, `countershaft.html`, `rod-end.html`, `scissor-lift.html`, `vtol-study.html`, `rocket-sim.html`, `rocket-design.html` | One page per project: its name, one large picture with a sentence beside it, then the other pictures in rows. The countershaft page is in German and in chapters, with a 3D model, tables, charts and downloads. |
| `drawings.html` | Drawings + Misc: exactly what is in that media folder, shuffled so that pictures of the same kind or project do not stand together. |
| `aerial.html` | Aerial Photography. |
| `certifications.html` | The courses. |
| `404.html` | Shown for any address that does not exist. Its paths start with `/`. |
| `project.html` | Only sends old links (`project.html?p=rod-end`) on to the new pages. |

All text is in the pages themselves. They can be read without JavaScript and
printed. `sitemap.xml` and `robots.txt` are for search engines; every page says
in its head which address is the original one (`rel="canonical"`).

## Changing something

After every change to a page, a picture, `site.css` or one of the scripts
(`site.js`, `field.js`, `gearbox.js`):

```bash
pip3 install pillow        # once
python3 tools/pages.py
```

It writes each picture's size and its place in its row into the pages, makes the smaller copies that
phones and galleries load (`assets/sized/`, never edited by hand), removes
those no longer needed, stamps new versions on the styles and scripts so that
no browser shows old ones, and keeps `sitemap.xml` with the day each page last
changed. It stops if a picture is missing, and changes nothing when there is
nothing to do.

**As little text as possible.** Pictures have no captions, neither on the page
nor when they are opened. What one shows stands in its `alt`, for screen
readers and search engines, so that has to say it all.

**A picture.** Copy a `<figure>` in the page and change three things: the link,
`src` and `alt`. Leave out `srcset`, `sizes`, `width`, `height` and `style`; the
tool adds them. Take the location out of photos first (EXIF).

```html
<figure class="item" data-reveal>
  <a class="item__media" href="assets/drawings/new.jpg"><img src="assets/drawings/new.jpg" alt="Flange, hand-drafted detail drawing" loading="lazy" decoding="async"></a>
</figure>
```

**Rows.** A gallery fills rows of one height with whole pictures, whatever their
format. `--row` on it says how high a row may be, in percent of its width:
`<div class="gallery" style="--row: 21%">`. A smaller number puts more pictures
side by side. If the last row does not come out full, change the number a
little or move a picture. On a phone each picture takes the whole width; with
`--phone: 42%` as well they go in twos, and those with `item--large` alone.

**Pictures by others** are credited in one line under the pictures of their page
(`credit`): photos by NASA, which are free to use with that credit, and the
Baby Shark model (CC BY 4.0). The trade study's PDF names its pictures on the
last page. Any other picture needs its owner's permission first.

**The drawn figures** (hover power, nozzle contour, chamber sizing) are
calculated by `tools/figures.js` from the numbers of the study and the lecture.
It is only needed when one of them changes; its first lines say how to run it.

**The countershaft page.** A figure there says itself how many of the twelve
columns it takes (`span-4`, `span-8`, `span-12`); several together are a
`gallery` like everywhere else. Its numbers come from the strength calculation, which the
page offers as a workbook and as a PDF: a changed value has to change in all
three. The charts are SVG on white (`is-light chart`) and are never made
smaller than they can be read: on a phone they scroll sideways.

**A project.** Copy a project page and change its name, its sentence, its
pictures and, in the head, the title, the description and the addresses. The
large picture (`lead`) is the one of its card. Then add the card to
`projects.html` and a picture to `SHARE` in `tools/thumbs.py`, and run both
tools.

**Preview cards and link pictures.** `python3 tools/thumbs.py` makes the cards
of the home page (`assets/thumbs/`) and the pictures a link is shown with in
messages (`assets/share/`) from the lists at its top. Run `tools/pages.py`
after it.

## How it works

- `site.css` — all styles. The one typeface is Geist, self-hosted in
  `assets/fonts/` (SIL Open Font License, `assets/fonts/OFL.txt`).
- `site.js` — the menu; page changes, which swap `<main>` in place so that the
  sky never restarts, and which remember how far down each page was; pictures
  flowing in as they come up; the preview cards; and the viewer.
  - Between Projects and a project, the project's picture moves from its card to
    its place on the page and back (View Transitions). A browser that does not
    know them fades the pages as everywhere else.
  - The preview cards: pointing at a category deals six of its pictures out of
    the label. It opens in two steps: the first click or tap holds the pile,
    the second one (on the label, a card or the hint below) opens the page.
  - The viewer: arrows, keys or a swipe move on. A click, a double tap, a
    pinch, or the wheel with Ctrl zooms in. Escape, a click beside the
    picture, a drag downwards or the Back button closes it.
- `gearbox.js` — the 3D model on the countershaft page. It is loaded only when
  its place comes into view, and drawn only while it can be seen and something
  moves. The gears turn with their real ratios, 45 times slower. Dragging, a
  sideways swipe or the arrow keys turn the view, and the camera steps back
  far enough that nothing is cut off. On a slow device the sky behind it rests
  first, then it is drawn less sharply. Without WebGL a picture stands in.
  - The model is `assets/projects/countershaft/antrieb.glb` (Meshopt). Each
    part is a node named `part__material` with its origin on its own axis;
    `gearbox.js` turns and shifts them by these names.
  - `assets/vendor/three.js` holds the parts of three.js it needs, in one file
    (MIT, `assets/vendor/LICENSES.txt`). `tools/three.mjs` is the list of them
    and says how to make the file; it is only needed when that list changes.
- `field.js` — the background: a night sky in WebGL, drawn additively on black
  and laid out anew on every visit, in a worker, so the page never waits for
  it. Most of the stars are very fine and far away and follow a map: one broad
  band along a diagonal, like the Milky Way, swelling into a bulge, bunched
  into star clouds and cut by dark lanes. In it are a few globular clusters,
  three galaxies and two nebulae. The other stars lie at every distance in
  front: the view drifts slowly sideways, so near stars pass faster than far
  ones, and the same parallax answers the pointer and scrolling. Nothing is
  drawn at the pointer; the stars near it are carried a few px along and swing
  back. Clicks and page changes send a ring through the sky. On a slow device
  the stars are thinned out gradually, and while a picture covers the sky it
  rests. Without WebGL the background is plain black.
- `assets/brand/` — the K mark. `k-mark.svg` is the one in use, traced from
  `k-mark.png`; that and `k-logo.jpg` are kept as originals.

With "reduce motion" switched on in the system, the sky almost stands still,
the gears turn only when asked to, and the preview cards and transitions are
left out.

## Visits

GoatCounter (no cookies) counts visits per day, pages, referrers and countries
at <https://eckainz.goatcounter.com>. Every page loads its `count.js`;
`site.js` counts the in-place page changes too. Localhost is never counted. To
keep your own visits out, open `https://etiennekainz.com/#toggle-goatcounter`
once in each browser you use.

## Run locally

Page changes use `fetch`, so serve the folder over HTTP:

```bash
python3 -m http.server 8080
```

Then open <http://localhost:8080>.

## Publish

GitHub Pages serves the root of the `main` branch at the address in `CNAME`:
pushing to `main` publishes the site within a few minutes. There is no build
step; keep `.nojekyll`.
