"""Small pictures made from the large ones: the home page's preview cards and
the pictures a link to a page is shown with in messages and posts.

Preview cards: six hand-picked pictures per category as 4:3 WebP thumbnails in
assets/thumbs/<category>-<n>.webp (site.js deals them out when a category is
pointed at). The picks are the most striking picture of each project or page,
not simply the first ones. The last card of each list lies on top of the pile,
so put the strongest picture last. A pick can be (path, crop) to zoom in, the
crop given as fractions of the picture: (left, top, right, bottom), or
(path, share) to show a picture on a plain background larger than usual, the
share being how much of the card it takes up. See-through project pictures
stand on black like on their pages, logos on white.

Link pictures: one 1200 x 630 JPEG per page in assets/share/<page>.jpg. The
home page's, assets/share/home.jpg, was drawn by hand and is left alone.

Run after changing the picks, then tools/pages.py:

    python3 tools/thumbs.py

Needs Pillow.
"""
import io
import os
import sys

from PIL import Image, ImageCms, ImageOps

PICKS = {  # six each, in step with DECK_SIZE in site.js
    "projects": [
        "assets/projects/scissor-lift/render-below.webp",
        ("assets/projects/nc-01/split.webp", (0.11, 0.0, 0.81, 1.0)),
        "assets/projects/rod-end/render-bearing.webp",
        "assets/projects/countershaft/eingriff.webp",
        "assets/projects/nc-01/wall-glow.webp",
        ("assets/projects/countershaft/schnitt.webp", 0.98),
    ],
    "drawings": [
        "assets/drawings/dwg-01.jpg",
        "assets/drawings/dwg-06.png",
        "assets/drawings/dwg-09.jpg",
        "assets/drawings/tmr-l-ar-desk.webp",
        ("assets/projects/countershaft/kreislauf.webp", (0.0, 0.1, 1.0, 0.725)),
        "assets/drawings/tmr-l-cfd-v2-mesh.webp",
    ],
    "aerial": [
        "assets/aerial/aerial-09.jpg",
        "assets/aerial/aerial-16.jpg",
        "assets/aerial/aerial-23.jpg",
        "assets/aerial/aerial-13.jpg",
        "assets/aerial/aerial-19.jpg",
        "assets/aerial/aerial-08.jpg",
    ],
    "certifications": [
        "assets/certs/duke.jpg",
        "assets/certs/hkust.jpg",
        "assets/certs/fig-solidworks.png",
        "assets/certs/fig-math.jpg",
        "assets/certs/fig-oilgas.jpg",
        "assets/certs/fig-quantum.png",
    ],
}
SHARE = {
    "projects": "assets/projects/countershaft/schnitt.webp",
    "night-light": "assets/projects/nc-01/back-lit.webp",
    "countershaft": "assets/projects/countershaft/schnitt.webp",
    "rod-end": "assets/projects/rod-end/render-iso.webp",
    "scissor-lift": "assets/projects/scissor-lift/render-below.webp",
    "vtol-study": ("assets/projects/vtol/arch-quad.png", (0.0, 0.1, 1.0, 1.0)),
    "rocket-sim": "assets/projects/rocket-sim/results.png",
    "rocket-design": "assets/projects/rocket-design/presentation.jpg",
    "drawings": "assets/drawings/tmr-l-cfd-v2-mesh.webp",
    "aerial": "assets/aerial/aerial-23.jpg",
}
WHOLE = {"projects", "countershaft", "rocket-sim", "scissor-lift"}  # shown whole on its own background instead of cropped
COUNT = 6
SIZE = (480, 360)
SHARE_SIZE = (1200, 630)
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "thumbs")


def flat_background(im):
    """The shared corner colour if the picture sits on a plain background
    (logos, drawings, CAD shots), else None (photos)."""
    w, h = im.size
    corners = [im.getpixel(p) for p in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1))]
    if max(max(c[i] for c in corners) - min(c[i] for c in corners) for i in range(3)) > 14:
        return None
    return tuple(sum(c[i] for c in corners) // 4 for i in range(3))


def on_paper(im, src):
    """The picture upright and without see-through parts: projects on black, logos on white."""
    im = ImageOps.exif_transpose(im).convert("RGBA")
    paper = Image.new("RGBA", im.size, "black" if src.startswith("assets/projects/") else "white")
    return Image.alpha_composite(paper, im).convert("RGB")


def card(src, view=None):
    with Image.open(os.path.join(ROOT, src)) as im:
        im = on_paper(im, src)
        if isinstance(view, tuple):
            crop = view
            w, h = im.size
            im = im.crop((round(crop[0] * w), round(crop[1] * h), round(crop[2] * w), round(crop[3] * h)))
            return ImageOps.fit(im, SIZE, Image.LANCZOS)
        bg = flat_background(im)
        if bg is None:
            return ImageOps.fit(im, SIZE, Image.LANCZOS)
        # Plain background: show the whole picture, padded with that colour.
        share = view or 0.86
        im.thumbnail((int(SIZE[0] * share), int(SIZE[1] * share)), Image.LANCZOS)
        out = Image.new("RGB", SIZE, bg)
        out.paste(im, ((SIZE[0] - im.width) // 2, (SIZE[1] - im.height) // 2))
        return out


def link_picture(src, crop=None, whole=False):
    with Image.open(os.path.join(ROOT, src)) as im:
        icc = im.info.get("icc_profile")
        im = on_paper(im, src)
    if icc:  # plain sRGB: not every service reads colour profiles
        im = ImageCms.profileToProfile(im, io.BytesIO(icc), ImageCms.createProfile("sRGB"))
    if crop:
        w, h = im.size
        im = im.crop((round(crop[0] * w), round(crop[1] * h), round(crop[2] * w), round(crop[3] * h)))
    if whole:
        return ImageOps.pad(im, SHARE_SIZE, Image.LANCZOS, color=im.getpixel((2, 2)))
    return ImageOps.fit(im, SHARE_SIZE, Image.LANCZOS)


def main():
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(os.path.join(ROOT, "assets", "share"), exist_ok=True)
    for page, pick in SHARE.items():
        src, crop = pick if isinstance(pick, tuple) else (pick, None)
        dst = os.path.join(ROOT, "assets", "share", page + ".jpg")
        link_picture(src, crop, page in WHOLE).save(dst, quality=86, optimize=True, progressive=True)
        print(f"share/{page}.jpg  {os.path.getsize(dst) // 1024:>3} KB  <- {src}")
    for key, sources in PICKS.items():
        if len(sources) != COUNT:
            sys.exit(f"{key}: {len(sources)} pictures, need {COUNT}")
        for n, pick in enumerate(sources, 1):
            src, view = pick if isinstance(pick, tuple) else (pick, None)
            if not os.path.exists(os.path.join(ROOT, src)):
                sys.exit(f"{key}: missing {src}")
            dst = os.path.join(OUT, f"{key}-{n}.webp")
            card(src, view).save(dst, "WEBP", quality=78, method=6)
            print(f"{key}-{n}.webp  {os.path.getsize(dst) // 1024:>3} KB  <- {src}")


if __name__ == "__main__":
    main()
