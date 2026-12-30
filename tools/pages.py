"""Keeps the pages in step with their files. Run it after changing a page, a
picture, the styles or the scripts:

    python3 tools/pages.py

Pictures: a new one needs only this in a page,

    <a class="item__media" href="assets/…"><img src="assets/…" alt="…"></a>

and this script writes the rest into the <img>: its width and height, and the
smaller copies a browser may choose from (srcset, sizes). In a gallery it also
writes the picture's width to height into its figure (--r), by which site.css
fills the rows. The copies are WebP, lie in assets/sized/ and carry a few letters of the picture's checksum in their
name: a changed picture gets a new address, so no browser shows an old one.
Copies no page uses any more are removed.

Versions: site.css and the scripts are linked with their checksum (?v=…), and
site.js gets that of the preview cards, for the same reason.

Sitemap: sitemap.xml lists every page that names itself as its original
(rel="canonical"), with the day its content last changed. Search engines come
back for a page when that day is newer than their last visit.

The pages stay plain HTML, and a second run changes nothing. Needs Pillow.
"""
import datetime
import glob
import hashlib
import io
import os
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

from PIL import Image, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = "https://etiennekainz.com/"
SIZED = "assets/sized"
QUALITY = 80

# Copies for a picture at least a fifth wider than the copy itself: the small
# one fills a phone or a narrow place, the large one a wide place on a sharp
# (2x) screen. Beyond that the picture itself is used.
WIDTHS = (900, 1700)

# What a picture stands in, and there: a gallery says how high its rows may be,
# in percent of its width, and on a phone too if the pictures go in twos there.
HOLDER = re.compile(r'<div class="(gallery|cards|cert__media)(?: span-(\d+))?"(?: style="--row: ([\d.]+)%(?:; --phone: ([\d.]+)%)?")?')
FIGURE = re.compile(r'(?:<(?:figure|a) class="(item[^"]*)"[^>]*>\s*)?<(?:a|div) class="item__media"[^>]*>\s*(<img [^>]*>)')
GAP = .0165  # between two pictures of a row, as a share of the page's width
LAST = .38   # a last row with more room left than this keeps its height
# How many of the page's 12 columns the pictures take elsewhere, in turn, the
# last one over and over. A figure in a chapter says so itself: span-8.
COLUMNS = {"cards": (8, 6), "cert__media": (2.8, 4.2)}
SPAN = re.compile(r'\bspan-(\d+)')
# A phone's screen is three times as sharp as the picture has to be: asking for
# three quarters of the width gets it the small copy.
PHONE = "(max-width: 500px) 75vw, (max-width: 760px) 94vw, "
HALF = "(max-width: 760px) 47vw, "

# Pictures with a place of their own.
SINGLE = {
    "home__photo": "(max-width: 760px) 184px, 316px",
    "model__still": PHONE + "94vw",
    "hero": "(max-width: 760px) 98vw, 80vw",
    "lead": "(max-width: 500px) 75vw, (max-width: 1000px) 94vw, 65vw",
}

ORDER = ("class", "src", "srcset", "sizes", "width", "height", "alt")


def checksum(*paths):
    sha = hashlib.sha1()
    for path in paths:
        with open(os.path.join(ROOT, path), "rb") as f:
            sha.update(f.read())
    return sha.hexdigest()[:8]


def opened(path):
    im = ImageOps.exif_transpose(Image.open(os.path.join(ROOT, path)))
    if im.mode == "RGBA" and im.getchannel("A").getextrema()[0] == 255:
        return im.convert("RGB"), im.info.get("icc_profile")
    if im.mode not in ("RGB", "RGBA"):
        im = im.convert("RGBA" if "transparency" in im.info else "RGB")
    return im, im.info.get("icc_profile")


def encoded(im, icc):
    """As WebP: without loss where that costs little (drawings, diagrams)."""
    extra = {"icc_profile": icc} if icc else {}
    lossy, exact = io.BytesIO(), io.BytesIO()
    im.save(lossy, "WEBP", quality=QUALITY, method=6, **extra)
    im.save(exact, "WEBP", lossless=True, quality=60, method=4, **extra)
    return min(lossy, exact, key=lambda b: b.tell() / (1.8 if b is exact else 1)).getvalue()


def copies(path):
    """Makes a picture's copies; returns its size and [(address, width)]."""
    im, icc = opened(path)
    name = os.path.splitext(os.path.basename(path))[0]
    heavy = os.path.getsize(os.path.join(ROOT, path)) > 100_000 and not path.endswith(".webp")
    widths = [w for w in WIDTHS if im.width >= w * 1.2]
    if "headshot" in path:
        widths = [640]
    elif not widths and heavy:
        widths = [im.width]  # small already, but no WebP yet
    made = []
    for width in widths:
        copy = f"{SIZED}/{name}-{checksum(path)}-{width}.webp"
        full = os.path.join(ROOT, copy)
        if not os.path.exists(full):
            size = (width, round(im.height * width / im.width))
            data = encoded(im if size == im.size else im.resize(size, Image.LANCZOS), icc)
            with open(full, "wb") as f:
                f.write(data)
        made.append((copy, width))
    return im.size, made


def rows(ratios, row):
    """The share of the width each picture of a gallery gets, as the browser
    lays them out (site.css): it puts pictures of the height `row` side by side
    until the next one would not fit, then lets them fill the row."""
    lines, used = [[]], 0
    for ratio in ratios:
        if lines[-1] and used + GAP + ratio * row > 1:
            lines.append([])
            used = 0
        used += ratio * row + (GAP if lines[-1] else 0)
        lines[-1].append(ratio)
    shares = []
    for line in lines:
        full = line is not lines[-1] or used + GAP + LAST > 1
        height = (1 - GAP * (len(line) - 1)) / sum(line) if full else row
        shares += [ratio * height for ratio in line]
    return shares


def places(page, info):
    """Every picture of a page to fill in: (start, end, tag, sizes), and every
    figure of a gallery with its picture's width to height: (start, ratio)."""
    images, figures = [], []
    for m in re.finditer(r'<img class="(home__photo|model__still)"[^>]*>', page):
        images.append((m.start(), m.end(), m.group(0), SINGLE[m.group(1)]))
    holders = list(HOLDER.finditer(page))
    inside = {}
    for m in FIGURE.finditer(page):
        figure, tag = m.group(1) or "", m.group(2)
        if re.search(r'src="[^"]+\.svg"', tag):
            continue  # a drawing in lines needs no copies: its size stands in the page
        single = [name for name in ("hero", "lead") if name in figure.split()]
        span = SPAN.search(figure)
        if single:
            images.append((m.start(2), m.end(2), tag, SINGLE[single[0]]))
        elif span:
            images.append((m.start(2), m.end(2), tag, PHONE + f"{round(int(span.group(1)) / 12 * 100)}vw"))
        else:
            before = [h for h in holders if h.start() < m.start()]
            if before:
                inside.setdefault(before[-1], []).append(m)
    for holder, found in inside.items():
        kind, span, row, phone = holder.groups()
        if kind == "gallery":
            ratios = [ratio(info, m.group(2)) for m in found]
            page_share = int(span or 12) / 12 * 95
            shares = [s * page_share for s in rows(ratios, float(row or 24) / 100)]
            figures += [(m.start(), r) for m, r in zip(found, ratios)]
        else:
            columns = COLUMNS[kind]
            shares = [columns[min(i, len(columns) - 1)] / 12 * 100 for i in range(len(found))]
        for m, share in zip(found, shares):
            small = phone and "item--large" not in m.group(1)
            images.append((m.start(2), m.end(2), m.group(2), (HALF if small else PHONE) + f"{round(share)}vw"))
    return images, figures


def ratio(info, tag):
    width, height = info[re.search(r'src="([^"?]+)', tag).group(1)][0]
    return width / height


def filled(tag, sizes, info):
    attributes = dict(re.findall(r'([\w-]+)="([^"]*)"', tag))
    source = attributes["src"]
    (width, height), made = info[source.split("?")[0]]
    attributes.update(width=str(width), height=str(height))
    attributes.pop("srcset", None)
    attributes.pop("sizes", None)
    if made:
        choice = [f"{copy} {w}w" for copy, w in made]
        if made[-1][1] < width:
            choice.append(f"{source} {width}w")
        attributes.update(srcset=", ".join(choice), sizes=sizes)
    names = [n for n in ORDER if n in attributes] + [n for n in attributes if n not in ORDER]
    return "<img " + " ".join(f'{n}="{attributes[n]}"' for n in names) + ">"


def write(path, text):
    full = os.path.join(ROOT, path)
    with open(full, encoding="utf-8") as f:
        if f.read() == text:
            return
    with open(full, "w", encoding="utf-8") as f:
        f.write(text)
    print("updated", path)


def read(path):
    with open(os.path.join(ROOT, path), encoding="utf-8") as f:
        return f.read()


def committed(name):
    """A page as it stands in the last commit, or None."""
    try:
        return subprocess.run(["git", "show", f"HEAD:{name}"], cwd=ROOT,
                              capture_output=True, check=True).stdout.decode("utf-8")
    except (OSError, subprocess.CalledProcessError):
        return None


def content(page):
    """A page without what this script writes into it."""
    page = re.sub(r"\?v=\w+", "", page)
    page = re.sub(r' style="--r: [\d.]+"', "", page)
    return re.sub(r' (?:srcset|sizes|width|height)="[^"]*"', "", page)


def sitemap(pages):
    """The pages in the order they have there, new ones at the end. A page that
    differs from the last commit gets today's date, the others keep theirs."""
    listed = re.findall(r"<loc>([^<]+)</loc>(?:<lastmod>([^<]+)</lastmod>)?", read("sitemap.xml"))
    dates, today = dict(listed), datetime.date.today().isoformat()
    lines = {}
    for name, page in pages.items():
        address = SITE + ("" if name == "index.html" else name)
        if f'<link rel="canonical" href="{address}">' not in page:
            continue
        before = committed(name)
        changed = before is not None and content(before) != content(page)
        date = today if changed or not dates.get(address) else dates[address]
        lines[address] = f"  <url><loc>{address}</loc><lastmod>{date}</lastmod></url>\n"
    order = [a for a in dates if a in lines] + [a for a in lines if a not in dates]
    write("sitemap.xml", '<?xml version="1.0" encoding="UTF-8"?>\n'
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
          + "".join(lines[a] for a in order) + "</urlset>\n")


def main():
    os.makedirs(os.path.join(ROOT, SIZED), exist_ok=True)
    pages = {os.path.basename(p): read(p) for p in sorted(glob.glob(os.path.join(ROOT, "*.html")))}

    # The preview cards' version, then the styles' and scripts'.
    cards = sorted(glob.glob(os.path.join(ROOT, "assets/thumbs/*.webp")))
    write("site.js", re.sub(r'(DECK_VERSION = ")[^"]*"', rf'\g<1>{checksum(*cards)}"', read("site.js")))
    version = {name: checksum(name) for name in ("site.css", "site.js", "field.js", "gearbox.js")}

    wanted = {}
    for name, page in pages.items():
        for tag in re.findall(r'<img class="(?:home__photo|model__still)"[^>]*>', page) + [m.group(2) for m in FIGURE.finditer(page)]:
            source = re.search(r'src="([^"?]+)', tag).group(1)
            if source.endswith(".svg"):
                continue
            if not os.path.exists(os.path.join(ROOT, source)):
                sys.exit(f"{name}: there is no {source}")
            wanted[source] = None
        for link, source in re.findall(r'<a class="item__media" href="([^"]+)"[^>]*><img [^>]*?src="([^"]+)"', page):
            if link != source:
                sys.exit(f"{name}: the link {link} is not to its picture {source}")
    with ThreadPoolExecutor() as pool:
        info = dict(zip(wanted, pool.map(copies, wanted)))

    for name, page in pages.items():
        page = re.sub(r'(<figure class="item[^"]*") style="--r: [\d.]+"', r"\1", page)
        images, figures = places(page, info)
        changes = [(start, end, filled(tag, sizes, info)) for start, end, tag, sizes in images]
        for start, r in figures:
            end = page.index('"', page.index('"', start) + 1) + 1
            changes.append((start, end, page[start:end] + f' style="--r: {r:.4g}"'))
        for start, end, text in sorted(changes, reverse=True):  # from the end, so the places hold
            page = page[:start] + text + page[end:]
        for file, v in version.items():
            page = re.sub(rf'(["/]{re.escape(file)})(\?v=\w+)?"', rf'\1?v={v}"', page)
        write(name, page)
        pages[name] = page
    sitemap(pages)

    used = {copy for _, made in info.values() for copy, _ in made}
    for path in glob.glob(os.path.join(ROOT, SIZED, "*.webp")):
        copy = os.path.relpath(path, ROOT)
        if copy not in used:
            os.remove(path)
            print("removed", copy)
    total = sum(os.path.getsize(os.path.join(ROOT, copy)) for copy in used)
    print(f"{len(wanted)} pictures, {len(used)} copies, {total / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
