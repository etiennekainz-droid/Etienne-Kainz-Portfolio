/* Site behaviour: the menu, page changes that keep the background running,
   pictures flowing in, the home page's preview cards, the viewer that
   pictures open in, and the stage of a 3D model. Every page is plain HTML and
   can be read without it. */
(() => {
  "use strict";

  const doc = document;
  const root = doc.documentElement;
  const body = doc.body;
  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const calm = () => motion.matches;
  const noField = { setScene() {}, pulse() {}, ripple() {}, rest() {} };
  const field = () => window.EKField || noField;

  const all = (selector, scope) => Array.from((scope || doc).querySelectorAll(selector));
  const closest = (target, selector) => (target && target.closest ? target.closest(selector) : null);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

  // What a screen reader should hear although nothing on the page has the
  // focus: the new page after a page change, and how the preview cards open.
  const status = doc.createElement("p");
  status.className = "offscreen";
  status.setAttribute("role", "status");
  body.appendChild(status);

  // ------------------------------------------------------------------ menu
  const menu = doc.getElementById("menu");
  const menuToggle = doc.getElementById("menuToggle");
  const menuLabel = menuToggle && menuToggle.querySelector(".menu-toggle__label");
  let menuFrom = null; // what the menu was opened with: it gets the focus back

  const menuOpen = () => root.classList.contains("menu-open");

  // `leaving`: the menu closes because the page changes, which then takes care
  // of the focus itself.
  function setMenu(open, leaving) {
    if (!menu || !menuToggle || open === menuOpen()) return;
    const main = doc.querySelector("main");
    if (open) {
      menuFrom = doc.activeElement;
      deck.close();
    }
    root.classList.toggle("menu-open", open);
    root.classList.toggle("is-locked", open);
    menuToggle.setAttribute("aria-expanded", String(open));
    if (menuLabel) menuLabel.textContent = open ? "Close" : "Menu";
    if (open) {
      const first = menu.querySelector("a");
      if (first) first.focus({ preventScroll: true });
      if (main) main.inert = true;
      return;
    }
    if (main) main.inert = false;
    if (!leaving) {
      const back = menuFrom && menuFrom !== body && menuFrom.isConnected ? menuFrom : menuToggle;
      back.focus({ preventScroll: true });
    }
    menuFrom = null;
  }

  // The page's name in the address: "" for the home page, "projects" for
  // /projects.html and for /projects, which GitHub Pages serves as well.
  function pageName(href) {
    const file = new URL(href, window.location.href).pathname.split("/").pop();
    return file.replace(/\.html$/, "").replace(/^index$/, "");
  }

  function markCurrent() {
    if (!menu) return;
    const page = body.getAttribute("data-page");
    const here = page === "project" ? "projects" : page === "404" ? null : pageName(window.location.href);
    all("nav a", menu).forEach((link) => {
      if (pageName(link.href) === here) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    });
  }

  // -------------------------------------------------------------- pictures
  // Those still below the window wait there and flow in as they come up.
  // Nothing is hidden before this runs, so nothing stays hidden without it.
  let observer = null;

  function reveal(scope) {
    if (observer) observer.disconnect();
    observer = null;
    all(".item__media img", scope).forEach(fadeIn);
    if (calm() || !("IntersectionObserver" in window)) return;
    const edge = window.innerHeight * 0.94;
    const waiting = all("[data-reveal]", scope).filter((el) => el.getBoundingClientRect().top > edge);
    waiting.forEach((el) => el.classList.add("is-waiting"));
    observer = new IntersectionObserver((entries) => {
      entries
        .filter((entry) => entry.isIntersecting || entry.boundingClientRect.top < 0)
        .forEach((entry, i) => show(entry.target, i * 0.09));
    }, { rootMargin: "0px 0px -6% 0px" });
    waiting.forEach((el) => observer.observe(el));
  }

  function show(el, delay) {
    el.style.setProperty("--d", delay.toFixed(2) + "s");
    el.classList.remove("is-waiting");
    if (observer) observer.unobserve(el);
  }

  function fadeIn(img) {
    if (img.complete) return;
    const done = () => img.classList.remove("is-loading");
    img.classList.add("is-loading");
    img.addEventListener("load", done, { once: true });
    img.addEventListener("error", done, { once: true });
  }

  // -------------------------------------------------------------- 3D model
  // The module that runs a page's model (data-model) is fetched when its stage
  // is about to come into view, and what it set up goes when the page changes.
  let clearStage = () => {};

  function setStage(scope) {
    clearStage();
    clearStage = () => {};
    const stage = scope.querySelector("[data-model]");
    if (!stage || !("IntersectionObserver" in window)) return;
    let gone = false;
    let unmount = null;
    const near = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      near.disconnect();
      import(new URL(stage.getAttribute("data-model"), window.location.href).href).then((model) => {
        if (!gone) unmount = model.mount(stage);
      }).catch(() => stage.classList.add("is-still"));
    }, { rootMargin: "20% 0px" });
    near.observe(stage);
    clearStage = () => {
      gone = true;
      near.disconnect();
      if (unmount) unmount();
    };
  }

  // ---------------------------------------------------------------- viewer
  const viewer = makeViewer();

  // A picture opens over the page: it grows out of its place in the gallery
  // and goes back there. Arrows, keys or a swipe move on; a click, a double
  // tap, a pinch or the wheel with Ctrl zooms in, as far as the picture has
  // detail to show, and dragging moves it about. A drag downwards, Escape, a
  // click beside the picture or the Back button closes it.
  function makeViewer() {
    const GAP = 32;         // px between two neighbours while they slide
    const LIGHT = 48;       // px of white around a logo or plot
    const EASE = "cubic-bezier(.2, .7, .1, 1)";
    let el = null;          // built on first use
    let shade = null;
    let stage = null;
    let track = null;
    let said = null;        // what a screen reader hears of a picture
    let slides = [];        // left, middle, right
    let items = [];         // the pictures of the page
    let language = "";      // and the language of their descriptions
    let index = 0;
    let isOpen = false;
    let turn = 0;           // counts opening and closing, so a late timer knows it is late
    let sliding = null;     // the running slide, and what it moves on by
    let zoom = 1;
    let panX = 0;
    let panY = 0;
    let ownStep = false;    // the history holds a step for the open viewer
    let goingBack = false;  // it is being taken out again: that is no page change

    // Gestures: the fingers down, what they are doing, where it began.
    const fingers = new Map();
    let doing = "";         // swipe | pull | pan | pinch | none
    let from = null;
    let pinch = null;
    let lastTap = { t: -1000, x: 0, y: 0 };

    const wrap = (i) => ((i % items.length) + items.length) % items.length;
    const middle = () => slides[1];

    function collect(scope) {
      language = scope.lang;
      items = all("a.item__media", scope).map((link) => {
        const img = link.querySelector("img");
        const figure = link.closest("figure") || link;
        return {
          link: link,
          img: img,
          w: Number(img.getAttribute("width")) || 1600,
          h: Number(img.getAttribute("height")) || 1200,
          light: figure.classList.contains("is-light")
        };
      });
    }

    function build() {
      el = doc.createElement("div");
      el.className = "viewer";
      el.tabIndex = -1;
      el.lang = "en";
      el.setAttribute("role", "dialog");
      el.setAttribute("aria-modal", "true");
      el.setAttribute("aria-label", "Picture viewer");
      el.innerHTML =
        '<div class="viewer__shade"></div>' +
        '<div class="viewer__stage"><div class="viewer__track">' +
          '<div class="viewer__slide"></div><div class="viewer__slide"></div><div class="viewer__slide"></div>' +
        '</div></div>' +
        '<p class="offscreen" role="status"></p>' +
        '<button class="viewer__nav viewer__nav--prev" type="button" aria-label="Previous picture">←</button>' +
        '<button class="viewer__nav viewer__nav--next" type="button" aria-label="Next picture">→</button>' +
        '<button class="viewer__close menu-toggle" type="button"><span>Close</span></button>';
      shade = el.querySelector(".viewer__shade");
      stage = el.querySelector(".viewer__stage");
      track = el.querySelector(".viewer__track");
      said = el.querySelector("[role='status']");
      slides = all(".viewer__slide", el).map((node) => ({ el: node, item: null, img: null, w: 0, h: 0, most: 1 }));
      el.querySelector(".viewer__nav--prev").addEventListener("click", () => go(-1));
      el.querySelector(".viewer__nav--next").addEventListener("click", () => go(1));
      el.querySelector(".viewer__close").addEventListener("click", () => close());
      stage.addEventListener("pointerdown", down);
      stage.addEventListener("pointermove", move);
      stage.addEventListener("pointerup", up);
      stage.addEventListener("pointercancel", up);
      stage.addEventListener("wheel", wheel, { passive: false });
      // Safari reports a trackpad pinch as a gesture of its own.
      let base = 1;
      stage.addEventListener("gesturestart", (event) => { event.preventDefault(); base = zoom; });
      stage.addEventListener("gesturechange", (event) => {
        event.preventDefault();
        if (!fingers.size) zoomAt(event.clientX, event.clientY, base * event.scale);
      });
      window.addEventListener("resize", () => {
        if (!isOpen) return;
        land();
        unzoom(false);
        line();
        slides.forEach(fit);
      });
      body.appendChild(el);
    }

    // The three slides side by side, a window's width apart.
    function line() {
      const pitch = el.clientWidth + GAP;
      slides.forEach((slide, i) => {
        slide.el.style.transform = i === 1 ? "" : "translate3d(" + (i - 1) * pitch + "px, 0, 0)";
      });
    }

    // A slide's picture as large as its room allows, never larger than it is.
    function fit(slide) {
      if (!slide.item) return;
      const pad = slide.item.light ? LIGHT : 0;
      const w = slide.item.w + 2 * pad;
      const h = slide.item.h + 2 * pad;
      const r = Math.min(slide.el.clientWidth / w, slide.el.clientHeight / h, 1);
      slide.w = w * r;
      slide.h = h * r;
      // As far as the picture has detail; two fingers always get to twice.
      slide.most = Math.max(1, 1 / r);
      slide.img.style.width = slide.w.toFixed(2) + "px";
      slide.img.style.height = slide.h.toFixed(2) + "px";
      slide.img.style.padding = (pad * r).toFixed(2) + "px";
      slide.img.classList.toggle("can-zoom", slide.most > 1.2);
    }

    // Put a picture on a slide. The one from the gallery, which is there
    // already, stands in until the full one has loaded over it.
    function fill(slide, i) {
      const item = items[wrap(i)];
      if (slide.item !== item) {
        const img = new Image();
        const thumb = item.img;
        img.decoding = "async";
        img.draggable = false;
        if (item.light) img.className = "is-light";
        if (thumb.complete && thumb.naturalWidth) {
          img.style.backgroundImage = 'url("' + (thumb.currentSrc || thumb.src) + '")';
        }
        slide.item = item;
        slide.img = img;
        slide.el.textContent = "";
        slide.el.appendChild(img);
      }
      fit(slide);
    }

    function load(slide, then) {
      const img = slide.img;
      if (img.src) {
        if (then && img.complete) then();
        else if (then) img.addEventListener("load", then, { once: true });
        return;
      }
      img.addEventListener("load", () => {
        img.style.backgroundImage = "";
        if (then) then();
      }, { once: true });
      img.alt = slide.item.img.alt;
      img.lang = language;
      img.src = slide.item.link.href;
    }

    // The current picture first, its neighbours once it is there.
    function loadAll() {
      const now = turn;
      const current = middle();
      load(current, () => {
        if (now !== turn || current !== middle() || items.length < 2) return;
        load(slides[0]);
        load(slides[2]);
      });
    }

    function fillAll() {
      fill(slides[1], index);
      if (items.length > 1) {
        fill(slides[0], index - 1);
        fill(slides[2], index + 1);
      }
      loadAll();
    }

    function label() {
      const item = items[index];
      said.lang = language;
      said.textContent = item.img.alt + (items.length > 1 ? " (" + (index + 1) + " / " + items.length + ")" : "");
    }

    // ---------------------------------------------------- opening and closing
    function animate(node, frames, ms) {
      if (calm() || !node.animate) return null;
      return node.animate(frames, { duration: ms, easing: EASE, fill: "both" });
    }

    // The picture in its place in the gallery, as a transform of the picture in
    // the viewer; a frame that crops it is matched with a clip.
    function place() {
      const a = items[index].link.getBoundingClientRect();
      if (!a.width || a.bottom < 0 || a.top > window.innerHeight) return null;
      const slide = middle();
      const b = slide.el.getBoundingClientRect();
      const s = Math.max(a.width / slide.w, a.height / slide.h);
      const x = a.left + a.width / 2 - (b.left + b.width / 2);
      const y = a.top + a.height / 2 - (b.top + b.height / 2);
      const cutX = Math.max(0, (slide.w - a.width / s) / 2);
      const cutY = Math.max(0, (slide.h - a.height / s) / 2);
      return {
        transform: "translate(" + x.toFixed(1) + "px, " + y.toFixed(1) + "px) scale(" + s.toFixed(4) + ")",
        clipPath: "inset(" + cutY.toFixed(1) + "px " + cutX.toFixed(1) + "px)"
      };
    }

    const FULL = { transform: "translate(0px, 0px) scale(1)", clipPath: "inset(0px 0px)" };

    // Everything behind the viewer is out of reach while it is open.
    function hold(on) {
      Array.from(body.children).forEach((node) => {
        if (node !== el && node !== status) node.inert = on;
      });
      root.classList.toggle("is-locked", on);
    }

    function open(i) {
      if (isOpen || !items[i]) return;
      if (goingBack) {
        // The step of the last one is still being taken out of the history.
        setTimeout(() => { goingBack = false; open(i); }, 120);
        return;
      }
      if (!el) build();
      isOpen = true;
      const now = ++turn;
      index = i;
      deck.close();
      el.classList.toggle("is-single", items.length < 2);
      el.classList.add("is-open");
      shade.style.opacity = shade.style.transition = "";
      line();
      fillAll();
      label();
      unzoom(false);
      hold(true);
      el.focus({ preventScroll: true });
      window.requestAnimationFrame(() => { if (now === turn) el.classList.add("is-shown"); });
      const start = place();
      const run = start && animate(middle().img, [start, FULL], 480);
      if (run) run.onfinish = () => run.cancel();
      // The sky rests once it is covered.
      setTimeout(() => { if (now === turn) field().rest(true); }, 520);
      // The viewer is a step in the history, so a phone's Back closes it.
      window.history.pushState({ step: step, viewer: true }, "");
      ownStep = true;
    }

    // `popped`: Back has closed it, so its step is gone already.
    // `atOnce`: the page changes, no time to go back into place.
    function close(popped, atOnce) {
      if (!isOpen) return;
      isOpen = false;
      const now = ++turn;
      const item = items[index];
      const slide = middle();
      land();
      field().rest(false);
      if (ownStep && !popped) {
        goingBack = true;
        window.history.back();
      }
      ownStep = false;
      hold(false);
      fingers.clear();
      doing = "";
      if (atOnce) { hide(); return; }
      // Back to the picture that was looked at last, wherever that is.
      if (item.link.isConnected) {
        const at = item.link.getBoundingClientRect();
        if (at.bottom < 0 || at.top > window.innerHeight) item.link.scrollIntoView({ block: "center" });
        const waiting = item.link.closest(".is-waiting");
        if (waiting) show(waiting, 0);
        item.link.focus({ preventScroll: true });
      }
      // From where it is now: it may be zoomed, pulled down or still opening.
      const goal = place();
      const look = window.getComputedStyle(slide.img);
      const here = {
        transform: look.transform === "none" ? FULL.transform : look.transform,
        clipPath: look.clipPath === "none" ? FULL.clipPath : look.clipPath
      };
      el.classList.remove("is-shown", "is-zoomed");
      shade.style.opacity = shade.style.transition = "";
      const run = goal && animate(slide.img, [here, goal], 360);
      if (!run) el.classList.add("is-fading");
      setTimeout(() => { if (now === turn) hide(); }, calm() ? 0 : 380);
    }

    function hide() {
      el.classList.remove("is-open", "is-shown", "is-zoomed", "is-fading");
      slides.forEach((slide) => {
        slide.item = null;
        slide.img = null;
        slide.el.textContent = "";
      });
    }

    // -------------------------------------------------------------- moving on
    function shift(x) {
      track.style.transform = x ? "translate3d(" + x + "px, 0, 0)" : "";
    }

    function go(by, at) {
      if (!isOpen || items.length < 2) return;
      land();
      unzoom(false);
      index = wrap(index + by);
      label();
      const goal = -by * (el.clientWidth + GAP);
      const run = animate(track, [
        { transform: "translate3d(" + (at || 0) + "px, 0, 0)" },
        { transform: "translate3d(" + goal + "px, 0, 0)" }
      ], 380);
      sliding = { by: by, run: run };
      if (run) run.onfinish = land;
      else land();
    }

    // End a slide, now if it is still running: the slides change places so that
    // the picture that came in is the middle one, and the far one is refilled.
    function land() {
      if (!sliding) return;
      const by = sliding.by;
      const run = sliding.run;
      sliding = null;
      if (by > 0) slides.push(slides.shift());
      else if (by < 0) slides.unshift(slides.pop());
      line();
      shift(0);
      if (run) {
        run.onfinish = null;
        run.cancel();
      }
      if (by) fillAll();
    }

    function springBack(x) {
      const run = animate(track, [
        { transform: "translate3d(" + x + "px, 0, 0)" },
        { transform: "translate3d(0px, 0, 0)" }
      ], 300);
      shift(0);
      sliding = { by: 0, run: run };
      if (run) run.onfinish = land;
      else land();
    }

    // ---------------------------------------------------------------- zooming
    function apply(ease) {
      const img = middle().img;
      if (!img) return;
      img.classList.toggle("is-easing", Boolean(ease));
      img.style.transform = zoom === 1 && !panX && !panY ? "" :
        "translate(" + panX.toFixed(1) + "px, " + panY.toFixed(1) + "px) scale(" + zoom.toFixed(4) + ")";
      el.classList.toggle("is-zoomed", zoom > 1.01);
    }

    function unzoom(ease) {
      zoom = 1;
      panX = panY = 0;
      if (middle()) apply(ease);
    }

    // The centre of the current slide's room, which zooming works from.
    function centre() {
      const b = middle().el.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    }

    // A zoomed picture never leaves a gap between its edge and the window's.
    function bound() {
      const c = centre();
      const w = middle().w * zoom / 2;
      const h = middle().h * zoom / 2;
      const vw = el.clientWidth;
      const vh = el.clientHeight;
      panX = 2 * w > vw ? clamp(panX, vw - c.x - w, w - c.x) : 0;
      panY = 2 * h > vh ? clamp(panY, vh - c.y - h, h - c.y) : clamp(0, h - c.y, vh - h - c.y);
    }

    // Zoom to a scale, the point of the picture under (x, y) staying there.
    function zoomAt(x, y, to, ease) {
      const c = centre();
      const next = clamp(to, 1, middle().most);
      panX = x - c.x - (x - c.x - panX) * next / zoom;
      panY = y - c.y - (y - c.y - panY) * next / zoom;
      zoom = next;
      if (zoom === 1) panX = panY = 0;
      else bound();
      apply(ease);
    }

    function toggleZoom(x, y) {
      if (zoom > 1.01) unzoom(true);
      else if (middle().most > 1.2) zoomAt(x, y, Math.min(middle().most, 3), true);
    }

    function wheel(event) {
      event.preventDefault();
      const px = event.deltaMode === 1 ? 16 : 1;
      if (event.ctrlKey || event.metaKey) {
        zoomAt(event.clientX, event.clientY, zoom * Math.exp(-clamp(event.deltaY * px, -40, 40) * 0.012));
      } else if (zoom > 1) {
        panX -= event.deltaX * px;
        panY -= event.deltaY * px;
        bound();
        apply();
      }
    }

    // ---------------------------------------------------------------- fingers
    function begin(point, event) {
      from = {
        x: point.x, y: point.y, panX: panX, panY: panY, t: event.timeStamp,
        type: event.pointerType, onPicture: event.target === middle().img
      };
      doing = "";
    }

    function down(event) {
      if (event.button || !isOpen) return;
      land();
      if (stage.setPointerCapture) stage.setPointerCapture(event.pointerId);
      const point = { x: event.clientX, y: event.clientY };
      fingers.set(event.pointerId, point);
      if (fingers.size === 1) begin(point, event);
      else if (fingers.size === 2) startPinch();
    }

    function startPinch() {
      const [a, b] = Array.from(fingers.values());
      if (doing === "swipe") shift(0);
      if (doing === "pull") shade.style.opacity = "";
      if (doing !== "pan" && zoom === 1) panX = panY = 0;
      doing = "pinch";
      pinch = {
        d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        x: (a.x + b.x) / 2, y: (a.y + b.y) / 2,
        zoom: zoom, panX: panX, panY: panY
      };
    }

    function movePinch() {
      const [a, b] = Array.from(fingers.values());
      const c = centre();
      const next = clamp(pinch.zoom * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d, 0.8, Math.max(2, middle().most));
      // What was between the fingers stays between them, wherever they go.
      panX = (a.x + b.x) / 2 - c.x - (pinch.x - c.x - pinch.panX) * next / pinch.zoom;
      panY = (a.y + b.y) / 2 - c.y - (pinch.y - c.y - pinch.panY) * next / pinch.zoom;
      zoom = next;
      if (zoom > 1) bound();
      apply();
    }

    function move(event) {
      const point = fingers.get(event.pointerId);
      if (!point) return;
      point.x = event.clientX;
      point.y = event.clientY;
      if (doing === "pinch") {
        if (fingers.size > 1) movePinch();
        return;
      }
      const dx = point.x - from.x;
      const dy = point.y - from.y;
      if (!doing) {
        if (Math.hypot(dx, dy) < 8) return;
        if (zoom > 1) doing = "pan";
        else if (from.type === "mouse") doing = "none";
        else if (Math.abs(dx) > Math.abs(dy)) doing = items.length > 1 ? "swipe" : "none";
        else doing = dy > 0 ? "pull" : "none";
      }
      if (doing === "pan") {
        panX = from.panX + dx;
        panY = from.panY + dy;
        bound();
        apply();
      } else if (doing === "swipe") {
        shift(dx);
      } else if (doing === "pull") {
        panX = dx * 0.4;
        panY = Math.max(0, dy);
        zoom = 1 - Math.min(0.12, panY / 3000);
        apply();
        shade.style.transition = "none";
        shade.style.opacity = (1 - Math.min(0.6, panY / 600)).toFixed(3);
      }
    }

    function up(event) {
      const point = fingers.get(event.pointerId);
      if (!point) return;
      fingers.delete(event.pointerId);
      if (doing === "pinch") {
        if (zoom < 1.05) unzoom(true);
        const rest = Array.from(fingers.values())[0];
        // One finger still down carries on moving the picture.
        if (rest) {
          begin(rest, event);
          doing = zoom > 1 ? "pan" : "none";
        } else doing = "";
        return;
      }
      if (fingers.size) return;
      const lost = event.type === "pointercancel";
      const ms = Math.max(1, event.timeStamp - from.t);
      const dx = point.x - from.x;
      const dy = point.y - from.y;
      const was = doing;
      doing = "";
      if (was === "swipe") {
        const far = Math.abs(dx) > el.clientWidth * 0.22 || (Math.abs(dx) > 24 && Math.abs(dx) / ms > 0.4);
        if (far && !lost) go(dx < 0 ? 1 : -1, dx);
        else springBack(dx);
      } else if (was === "pull") {
        shade.style.transition = "";
        if (!lost && (dy > 120 || (dy > 30 && dy / ms > 0.5))) close();
        else {
          shade.style.opacity = "";
          unzoom(true);
        }
      } else if (!was && !lost) tap(event);
    }

    function tap(event) {
      const x = event.clientX;
      const y = event.clientY;
      if (from.type === "mouse") {
        if (from.onPicture) toggleZoom(x, y);
        else close();
        return;
      }
      const again = event.timeStamp - lastTap.t < 320 && Math.hypot(x - lastTap.x, y - lastTap.y) < 40;
      lastTap = { t: again ? -1000 : event.timeStamp, x: x, y: y };
      if (again) toggleZoom(x, y);
      else if (!from.onPicture) close();
    }

    // True: the key was for the viewer.
    function key(event) {
      if (!isOpen) return false;
      if (event.metaKey || event.ctrlKey || event.altKey) return true;
      const c = centre();
      if (event.key === "Escape") {
        if (zoom > 1.01) unzoom(true);
        else close();
      } else if (event.key === "ArrowRight") go(1);
      else if (event.key === "ArrowLeft") go(-1);
      else if (event.key === "+" || event.key === "=") zoomAt(c.x, c.y, zoom * 1.5, true);
      else if (event.key === "-") zoomAt(c.x, c.y, zoom / 1.5, true);
      else if (event.key === "0") unzoom(true);
      return true;
    }

    return {
      collect: collect,
      key: key,
      close: close,
      openLink: (link) => open(items.findIndex((item) => item.link === link)),
      // A step in the history that was the viewer's: true if it was.
      popped: () => {
        if (goingBack) {
          goingBack = false;
          return true;
        }
        if (!isOpen) return false;
        close(true);
        return true;
      }
    };
  }

  // ------------------------------------------------------------------ deck
  // Home: pointing at a category deals a hand of its pictures out of the
  // label. One hand is re-dealt between categories, so running down the list
  // shuffles the same cards instead of swapping them out. Every card is a
  // damped spring (position, turn, scale, opacity) that tilts and catches the
  // light as it moves; the hand drifts, leans after the pointer and slowly
  // opens out. A category opens in two steps: the first click (or tap) holds
  // its hand on screen, the second click on the label, a card or the hint
  // under the pile opens the page. A click elsewhere or Escape lets go.
  const DECK_SIZE = 6; // tools/thumbs.py writes this many cards per category
  const DECK_VERSION = "63a941be"; // filled in by tools/pages.py, so no old cards show from a cache
  // The pile around its centre, in card widths and heights, and each card's
  // turn in degrees; later cards lie on top.
  const DECK_SLOTS = [
    [-0.66, -0.40, -13], [0.34, -0.52, 6], [0.84, 0.06, 14],
    [-0.36, 0.34, -7], [0.42, 0.46, 9], [-0.04, -0.02, -2]
  ];
  // How a hand opens out: from `spread` by `more`, growing by `grow`, in ms. A
  // tapped one does so faster and wider: there is no pointer to lean after.
  const DECK_OPEN = {
    mouse: { spread: 0.94, more: 0.14, grow: 0.05, ms: 2600 },
    touch: { spread: 0.94, more: 0.34, grow: 0.16, ms: 1200 }
  };
  const deck = calm() ? { intercept: () => false, launch() {}, close() {}, warm() {} } : makeDeck();

  function makeDeck() {
    let layer = null;
    let hint = null;
    const cards = [];
    const size = { w: 0, h: 0 };
    let mode = "idle"; // idle | open | launch
    let touch = false;
    let held = false;
    let current = null;
    let openedAt = 0;
    const anchor = { x: 0, y: 0 };
    const stage = { x: 0, y: 0 };
    const pointer = { x: 0, y: 0, on: false };
    let running = false;
    let last = 0;
    let hideTimer = 0;
    let launchTimer = 0;
    let pressType = "";
    const loaded = {};

    const navLink = (target) => closest(target, ".home__nav a[data-preview]");

    // The home page is fading out or gone. A pointer still drifting over its
    // labels then must not deal a fresh hand: nothing would ever take it back.
    const away = () => body.classList.contains("is-leaving") || body.getAttribute("data-page") !== "home";

    function sources(key) {
      const list = [];
      for (let i = 1; i <= DECK_SIZE; i += 1) list.push("assets/thumbs/" + key + "-" + i + ".webp?v=" + DECK_VERSION);
      return list;
    }

    function preload(key) {
      if (!key || loaded[key]) return;
      loaded[key] = sources(key).map((src) => {
        const img = new Image();
        img.decoding = "async";
        img.src = src;
        return img;
      });
    }

    function build() {
      if (layer) return;
      layer = doc.createElement("div");
      layer.className = "deck";
      layer.setAttribute("aria-hidden", "true");
      for (let i = 0; i < DECK_SIZE; i += 1) {
        const el = doc.createElement("div");
        el.className = "deck__card";
        el.innerHTML = '<img alt=""><img alt="">';
        layer.appendChild(el);
        const card = {
          el: el, imgs: el.querySelectorAll("img"), front: 0, src: "", hot: false,
          x: 0, y: 0, r: 0, s: 0.3, o: 0, vx: 0, vy: 0, vr: 0, vs: 0, vo: 0,
          k: 240 - i * 16, phase: i * 1.7, wake: 0
        };
        cards.push(card);
        el.addEventListener("click", openHeld);
        // A held hand: the card under the pointer lifts out of the pile.
        el.addEventListener("pointerenter", (event) => lift(card, true, event));
        el.addEventListener("pointerleave", (event) => lift(card, false, event));
      }
      hint = doc.createElement("div");
      hint.className = "deck__hint label";
      hint.addEventListener("click", openHeld);
      layer.appendChild(hint);
      body.appendChild(layer);
    }

    function lift(card, on, event) {
      if (event.pointerType === "touch") return;
      card.hot = on && held;
      card.el.style.zIndex = card.hot ? "10" : "";
    }

    // Open the held category: a click on one of its cards or on the hint.
    function openHeld(event) {
      if (!held || !current || mode !== "open") return;
      navigate(new URL(current.href, window.location.href), true, event.clientX, event.clientY);
    }

    // Cross-fade a card to a new picture once it has decoded.
    function setSource(card, src) {
      if (card.src === src) return;
      card.src = src;
      const next = card.imgs[1 - card.front];
      const prev = card.imgs[card.front];
      card.front = 1 - card.front;
      next.src = src;
      const swap = () => {
        if (card.src !== src) return;
        next.classList.add("is-on");
        prev.classList.remove("is-on");
      };
      if (next.decode) next.decode().then(swap, swap);
      else swap();
    }

    // How far a hand opened out reaches from its centre, in card widths.
    function outline(kind) {
      const spread = kind.spread + kind.more;
      const box = { l: 0, r: 0, t: 0, b: 0 };
      DECK_SLOTS.forEach((slot) => {
        const a = Math.abs(slot[2]) * Math.PI / 180;
        const w = (1 + kind.grow) * (Math.cos(a) + 0.75 * Math.sin(a)) / 2;
        const h = (1 + kind.grow) * (Math.sin(a) + 0.75 * Math.cos(a)) / 2;
        box.l = Math.min(box.l, slot[0] * spread - w);
        box.r = Math.max(box.r, slot[0] * spread + w);
        box.t = Math.min(box.t, slot[1] * 0.75 * spread - h);
        box.b = Math.max(box.b, slot[1] * 0.75 * spread + h);
      });
      return box;
    }

    // Where the hand settles: off the list, so a held hand (whose cards take
    // clicks) never lies over another label, and as large as the room there
    // allows. Two columns: the open space under the list, or under everything;
    // in a low window, over the intro beside the list, and over the title only
    // if there is no other way. One column: over the intro above the list.
    function place(link) {
      const rect = link.getBoundingClientRect();
      const list = link.parentNode.getBoundingClientRect();
      const main = doc.querySelector("main");
      const intro = main.querySelector(".home__intro").getBoundingClientRect();
      const pads = window.getComputedStyle(main);
      const vw = root.clientWidth;
      const vh = window.innerHeight;
      const nth = Array.prototype.indexOf.call(link.parentNode.children, link);
      const beside = list.left > vw * 0.35;
      const left = parseFloat(pads.paddingLeft);
      const right = vw - parseFloat(pads.paddingRight);
      const top = parseFloat(window.getComputedStyle(root).getPropertyValue("--header")) || 64;
      const under = 46; // room for the hint below the pile
      const o = outline(DECK_OPEN[touch ? "touch" : "mouse"]);
      const want = beside ? clamp(vw * 0.1, 118, 184) : clamp(vw * 0.3, 104, 150);
      // x and y say where in the room the pile sits: 0 start, 1 end, .5 middle.
      const floor = vh - 14 - under;
      const rooms = beside ? [
        { x0: list.left, x1: right, y0: list.bottom + 28, y1: floor, x: 0, y: 0, step: true },
        { x0: left, x1: right, y0: Math.max(list.bottom, intro.bottom) + 28, y1: floor, x: 1, y: 0 },
        { x0: left, x1: list.left - 26, y0: intro.top - 8, y1: floor, x: 1, y: 0.5 },
        { x0: left, x1: list.left - 26, y0: top + 4, y1: floor, x: 1, y: 0.5 }
      ] : [
        { x0: 12, x1: vw - 12, y0: intro.top - 8, y1: list.top - 14, x: 0.5, y: 0.5 },
        { x0: 12, x1: vw - 12, y0: top + 4, y1: list.top - 14, x: 0.5, y: 0.5 }
      ];
      rooms.forEach((room) => {
        room.w = Math.min(want, (room.x1 - room.x0) / (o.r - o.l), (room.y1 - room.y0) / (o.b - o.t));
      });
      const room = rooms.find((r) => r.w >= want * 0.78) || rooms.slice().sort((a, b) => b.w - a.w)[0];

      size.w = Math.max(room.w, 40);
      size.h = size.w * 0.75;
      layer.style.setProperty("--card", size.w.toFixed(1) + "px");
      anchor.x = rect.left + Math.min(rect.width * 0.18, 36);
      anchor.y = rect.top + rect.height / 2;
      // What the pile leaves free of its room, shared out by x and y.
      const spareX = Math.max(room.x1 - room.x0 - (o.r - o.l) * size.w, 0);
      const spareY = Math.max(room.y1 - room.y0 - (o.b - o.t) * size.w, 0);
      stage.x = room.x0 - o.l * size.w + spareX * room.x;
      stage.y = room.y0 - o.t * size.w + spareY * room.y;
      if (room.step) { // a little further on per label
        stage.x += Math.min(nth * size.w * 0.08, spareX);
        stage.y += Math.min(nth * 8, spareY);
      }
      // The hint: under the pile, or on its lower edge where the labels follow.
      const half = hint.offsetWidth / 2 + 12;
      const hx = clamp(stage.x + (o.l + o.r) / 2 * size.w, half, vw - half);
      const hy = stage.y + o.b * size.w + (beside ? 26 : -4);
      hint.style.transform = "translate(" + hx.toFixed(1) + "px," + hy.toFixed(1) + "px) translate(-50%, -50%)";
    }

    // Each card's goal this frame: x, y, turn, scale, opacity.
    function goal(card, i, now) {
      const slot = DECK_SLOTS[i];
      if (mode === "idle" || now < card.wake) {
        return [anchor.x, anchor.y, slot[2] * 0.3, 0.3, 0];
      }
      if (mode === "launch") {
        return [stage.x + slot[0] * size.w * 2.6, stage.y + slot[1] * size.h * 2.6, slot[2] * 2.2, 1.3, 0];
      }
      const kind = DECK_OPEN[touch ? "touch" : "mouse"];
      const age = Math.min((now - openedAt) / kind.ms, 1);
      const out = 1 - Math.pow(1 - age, 3);
      const spread = kind.spread + out * kind.more;
      let x = stage.x + slot[0] * size.w * spread + Math.sin(now * 0.0011 + card.phase) * 4;
      let y = stage.y + slot[1] * size.h * spread + Math.cos(now * 0.0009 + card.phase) * 5;
      if (pointer.on) {
        const depth = 0.03 + 0.022 * i;
        x += clamp((pointer.x - stage.x) * depth, -36, 36);
        y += clamp((pointer.y - stage.y) * depth, -20, 20);
      }
      let scale = 1 + out * kind.grow;
      if (card.hot) {
        y -= size.h * 0.12;
        scale += 0.12;
      }
      return [x, y, card.hot ? 0 : slot[2] + Math.sin(now * 0.0007 + card.phase) * 1.8, scale, 1];
    }

    function spring(card, key, vel, to, k, zeta, dt) {
      card[vel] += (k * (to - card[key]) - 2 * zeta * Math.sqrt(k) * card[vel]) * dt;
      card[key] += card[vel] * dt;
    }

    function frame(now) {
      const dt = clamp((now - last) / 1000, 0, 1 / 30);
      last = now;
      if (mode === "open" && current && !current.isConnected) close(); // its page was swapped out
      let settled = mode === "idle";
      cards.forEach((card, i) => {
        const g = goal(card, i, now);
        spring(card, "x", "vx", g[0], card.k, 0.58, dt);
        spring(card, "y", "vy", g[1], card.k, 0.58, dt);
        spring(card, "r", "vr", g[2], card.k * 0.8, 0.5, dt);
        spring(card, "s", "vs", g[3], card.k, 0.55, dt);
        spring(card, "o", "vo", g[4], 260, 1, dt);
        // Lean and tilt into the motion; the glint slides in with the swing.
        const tiltY = clamp(card.vx * 0.012, -32, 32);
        const tiltX = clamp(-card.vy * 0.012, -32, 32);
        const lean = clamp(card.vx * 0.004, -10, 10);
        const o = clamp(card.o, 0, 1);
        card.el.style.opacity = o.toFixed(3);
        card.el.style.transform =
          "translate3d(" + (card.x - size.w / 2).toFixed(1) + "px," + (card.y - size.h / 2).toFixed(1) + "px,0)" +
          " perspective(700px) rotateX(" + tiltX.toFixed(2) + "deg) rotateY(" + tiltY.toFixed(2) + "deg)" +
          " rotate(" + (card.r + lean).toFixed(2) + "deg) scale(" + Math.max(card.s, 0.01).toFixed(3) + ")";
        card.el.style.setProperty("--glint", clamp(-100 + Math.abs(tiltY) * 5 + Math.abs(tiltX) * 3, -100, 60).toFixed(1));
        if (o > 0.004 || Math.abs(card.vo) > 0.01) settled = false;
      });
      if (settled) {
        running = false;
        layer.classList.remove("is-live");
        return;
      }
      window.requestAnimationFrame(frame);
    }

    function run() {
      if (running) return;
      running = true;
      last = performance.now();
      layer.classList.add("is-live");
      window.requestAnimationFrame(frame);
    }

    function setDealt(link) {
      all(".home__nav .is-dealt").forEach((a) => a.classList.remove("is-dealt"));
      all(".home__nav.is-dealing").forEach((nav) => nav.classList.remove("is-dealing"));
      if (!link) return;
      link.classList.add("is-dealt");
      link.parentNode.classList.add("is-dealing");
    }

    function open(link, byTouch) {
      clearTimeout(hideTimer);
      if (link === current && mode === "open") return;
      const key = link.getAttribute("data-preview");
      build();
      preload(key);
      const now = performance.now();
      const fresh = mode !== "open";
      current = link;
      touch = byTouch;
      place(link);
      const list = sources(key);
      cards.forEach((card, i) => {
        if (fresh) {
          // Out of the label: the cards start stacked on it.
          card.x = anchor.x;
          card.y = anchor.y;
          card.r = DECK_SLOTS[i][2] * 0.3;
          card.s = 0.3;
          card.o = 0;
          card.vx = card.vy = card.vr = card.vs = card.vo = 0;
          card.wake = now + i * 42;
          setSource(card, list[i]);
          return;
        }
        // Re-deal: each card hops as its picture changes.
        card.wake = 0;
        setTimeout(() => {
          if (current !== link || mode !== "open") return;
          setSource(card, list[i]);
          card.vs += 1.6;
          card.vr += (i % 2 ? 1 : -1) * 160;
        }, i * 45);
      });
      if (fresh) openedAt = now;
      mode = "open";
      field().ripple(anchor.x, anchor.y, fresh ? 0.6 : 0.3);
      run();
    }

    function unhold() {
      held = false;
      cards.forEach((card) => {
        card.hot = false;
        card.el.style.zIndex = "";
      });
      if (layer) layer.classList.remove("is-held");
      if (hint) hint.classList.remove("is-on");
    }

    function close() {
      clearTimeout(hideTimer);
      if (mode !== "open") return;
      mode = "idle";
      current = null;
      touch = false;
      pointer.on = false;
      unhold();
      setDealt(null);
    }

    function closeSoon() {
      clearTimeout(hideTimer);
      if (!held) hideTimer = setTimeout(close, 110);
    }

    // First click on a category: deal its hand if it is not already out and
    // keep it there, cards clickable, with the hint showing the way on.
    function hold(link, byTouch, x, y) {
      build();
      const words = (byTouch ? "Tap" : "Click") + " again to open";
      hint.textContent = words;
      status.textContent = words + " " + link.textContent.trim();
      open(link, byTouch);
      place(link);
      held = true;
      setDealt(link);
      layer.classList.add("is-held");
      hint.classList.add("is-on");
      cards.forEach((card, i) => {
        setTimeout(() => {
          if (current !== link || !held) return;
          card.vs += 1.1;
          card.vy -= 160;
        }, i * 30);
      });
      field().ripple(x || anchor.x, y || anchor.y, 0.8);
    }

    // The page is changing: throw the hand outward as <main> fades.
    function launch() {
      clearTimeout(hideTimer);
      if (mode !== "open") return;
      mode = "launch";
      pointer.on = false;
      unhold();
      clearTimeout(launchTimer);
      launchTimer = setTimeout(() => {
        if (mode !== "launch") return;
        mode = "idle";
        current = null;
        touch = false;
      }, 700);
    }

    // A click on a category label. The first one holds the hand and returns
    // true (taken); a second click on the held label returns false, so the
    // router opens the page. Keyboard Enter (detail 0) opens straight away:
    // focus already shows the hand.
    function intercept(link, event) {
      if (event.detail === 0 || away() || !navLink(link)) return false;
      if (held && current === link && mode === "open") return false;
      hold(link, pressType === "touch", event.clientX, event.clientY);
      return true;
    }

    doc.addEventListener("pointerdown", (event) => {
      pressType = event.pointerType;
      const link = navLink(event.target);
      if (link) preload(link.getAttribute("data-preview"));
      else if (held && !closest(event.target, ".deck")) close(); // a click elsewhere lets go
    }, true);

    doc.addEventListener("pointerover", (event) => {
      if (event.pointerType === "touch" || held || away()) return;
      const link = navLink(event.target);
      if (link) open(link, false);
    });

    doc.addEventListener("pointerout", (event) => {
      if (event.pointerType === "touch" || held || touch || mode !== "open") return;
      const link = navLink(event.target);
      if (link && navLink(event.relatedTarget) !== link) closeSoon();
    });

    doc.addEventListener("pointermove", (event) => {
      if (event.pointerType === "touch" || touch || mode !== "open") return;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      pointer.on = true;
    }, { passive: true });

    doc.addEventListener("focusin", (event) => {
      const link = navLink(event.target);
      if (!link || held || away()) return;
      try {
        if (link.matches(":focus-visible")) open(link, false);
      } catch (error) { /* no :focus-visible: skip keyboard previews */ }
    });

    doc.addEventListener("focusout", (event) => {
      if (!touch && navLink(event.target)) closeSoon();
    });

    doc.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && held) close();
    });

    const follow = () => { if (mode === "open" && current && current.isConnected) place(current); };
    window.addEventListener("resize", follow);
    window.addEventListener("scroll", follow, { passive: true });

    return {
      intercept: intercept,
      launch: launch,
      close: close,
      // Fetch every category's cards ahead of time (mouse users, home page).
      warm: () => all(".home__nav a[data-preview]").forEach((link) => preload(link.getAttribute("data-preview")))
    };
  }

  // --------------------------------------------------- history and scrolling
  // Every step in the history remembers how far down its page was, so Back,
  // Forward and a reload return to the same place.
  const PLACES = "ek-places";
  let places = {};
  try { places = JSON.parse(window.sessionStorage.getItem(PLACES)) || {}; } catch (error) { /* private window */ }

  const newStep = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const address = (url) => url.pathname + url.search;

  if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual";
  let step = (window.history.state && window.history.state.step) || newStep();
  let shown = address(window.location); // the page on screen, also while the address is already the next one
  window.history.replaceState({ step: step }, "");

  function keepPlace() {
    places[step] = Math.round(window.scrollY);
  }

  window.addEventListener("scroll", () => {
    if (!body.classList.contains("is-leaving")) keepPlace();
  }, { passive: true });

  window.addEventListener("pagehide", () => {
    const steps = Object.keys(places);
    steps.slice(0, Math.max(0, steps.length - 60)).forEach((key) => delete places[key]);
    try { window.sessionStorage.setItem(PLACES, JSON.stringify(places)); } catch (error) { /* private window */ }
  });

  // ------------------------------------------------------------------ page
  function initPage() {
    const main = doc.querySelector("main");
    if (!main) return;
    const page = body.getAttribute("data-page");
    all("[data-year]", main).forEach((el) => { el.textContent = String(new Date().getFullYear()); });
    viewer.collect(main);
    reveal(main);
    setStage(main);
    markCurrent();
    field().setScene(page);
    if (page === "home" && window.matchMedia("(hover: hover)").matches) setTimeout(deck.warm, 1200);
    if (page === "projects") setTimeout(() => all(".item--project", main).forEach((card) => fetchPage(new URL(card.href)).catch(() => {})), 900);
  }

  // ---------------------------------------------------------------- router
  // Internal links swap <main> in place, so the sky never restarts; the
  // change sends a ring through it from where the link was clicked. Pages are
  // fetched as soon as a link is pointed at or touched, those of the projects
  // as soon as their list is there.
  let turns = 0;
  const pages = new Map();

  function fetchPage(url) {
    const key = address(url);
    if (!pages.has(key)) {
      const page = fetch(url.href, { credentials: "same-origin" }).then((response) => {
        if (!response.ok) throw new Error("HTTP " + response.status);
        return response.text();
      });
      page.catch(() => pages.delete(key));
      pages.set(key, page);
    }
    return pages.get(key);
  }

  // Visits: GoatCounter (count.js, loaded on every page) counts the page a
  // visitor lands on. Page changes made here never reload, so each one is
  // counted too, referred by the page it came from as a reload would be. It
  // counts the canonical address, so that one has to be up to date.
  let lastView = window.location.href;

  function countView() {
    const counter = window.goatcounter;
    if (counter && counter.count) counter.count({ referrer: lastView });
    lastView = window.location.href;
  }

  // What the head says about the page: its address, summary, and whether
  // search engines may list it.
  function syncHead(next) {
    ['link[rel="canonical"]', 'meta[name="description"]', 'meta[name="robots"]'].forEach((selector) => {
      const mine = doc.head.querySelector(selector);
      const theirs = next.head.querySelector(selector);
      if (mine) mine.remove();
      if (theirs) doc.head.appendChild(doc.importNode(theirs, true));
    });
  }

  // The address behind a link if it is another page of this site, else null.
  function internal(link) {
    if ((link.target && link.target !== "_self") || link.hasAttribute("download")) return null;
    const url = new URL(link.href, window.location.href);
    if (url.origin !== window.location.origin || !/(\.html|\/)$/.test(url.pathname)) return null;
    return url;
  }

  // A project's picture where it stands now: on its card in the list, or at
  // the top of its own page. Null while it is out of sight.
  function picture(name) {
    const holder = body.getAttribute("data-page") === "projects"
      ? all("main .item--project").find((card) => pageName(card.href) === name)
      : name === pageName(shown) && doc.querySelector("main .lead, main .hero");
    const media = holder && holder.querySelector(".item__media");
    const box = media && media.getBoundingClientRect();
    return box && box.bottom > 80 && box.top < window.innerHeight - 80 ? media : null;
  }

  // The next page in place of this one: all but how the change looks.
  function swap(next, url, push) {
    const main = next.querySelector("main");
    if (push) {
      step = newStep();
      window.history.pushState({ step: step }, "", url.href);
    } else {
      step = (window.history.state && window.history.state.step) || newStep();
      window.history.replaceState({ step: step }, "");
    }
    shown = address(url);
    doc.title = next.title;
    syncHead(next);
    body.setAttribute("data-page", next.body.getAttribute("data-page") || "page");
    // One page is in German; the menu around it stays as it is.
    if (!main.lang) main.lang = next.documentElement.lang;
    doc.querySelector("main").replaceWith(doc.importNode(main, true));
    window.scrollTo(0, push ? 0 : places[step] || 0);
    initPage();
    countView();
    doc.querySelector("main").focus({ preventScroll: true });
    status.lang = main.lang;
    status.textContent = doc.title;
  }

  // Between the list and a project, the project's picture goes from its one
  // place to its other one, and the rest changes behind it.
  function glide(next, url, push, from, name) {
    const small = from.querySelector("img");
    let to = null;
    from.style.viewTransitionName = "lead";
    const change = doc.startViewTransition(() => {
      swap(next, url, push);
      to = picture(name);
      if (!to) return null;
      const img = to.querySelector("img");
      const lead = closest(to, ".lead, .hero");
      if (lead) lead.style.animation = "none"; // it does not rise as well
      to.style.viewTransitionName = "lead";
      // The large file may still be on its way: until then, the one from before.
      img.classList.remove("is-loading");
      if (small.getAttribute("src") === img.getAttribute("src")) {
        to.style.background = 'url("' + (small.currentSrc || small.src) + '") 50% / cover';
      }
      return Promise.race([img.decode().catch(() => {}), wait(250)]);
    });
    const done = () => { if (to) to.style.viewTransitionName = ""; };
    change.ready.catch(() => {}); // left out, by a hidden tab for one: the page is there all the same
    change.finished.then(done, done);
    return change.updateCallbackDone;
  }

  // `still`: the browser has already shown the way there itself, as a phone
  // does when its Back is a swipe.
  function navigate(url, push, x, y, still) {
    const mine = ++turns;
    const leaving = body.classList.contains("is-leaving");
    const name = pageName(body.getAttribute("data-page") === "projects" ? url.href : shown);
    const between = body.getAttribute("data-page") === "projects" || pageName(url.href) === "projects";
    const from = between && doc.startViewTransition && !still && !leaving && !calm() &&
      !root.classList.contains("is-locked") ? picture(name) : null;
    if (!leaving) keepPlace();
    deck.launch();
    viewer.close(true, true);
    setMenu(false, true);
    if (!from) body.classList.add("is-leaving");
    field().pulse(x, y);
    Promise.all([fetchPage(url), wait(from || still || calm() ? 0 : 380)]).then(([html]) => {
      if (mine !== turns) return null;
      const next = new DOMParser().parseFromString(html, "text/html");
      if (!next.querySelector("main")) throw new Error("no main");
      if (from) return glide(next, url, push, from, name);
      body.classList.add("is-entering");
      swap(next, url, push);
      body.classList.remove("is-leaving");
      // One frame in the entering state, then let the transition run.
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => body.classList.remove("is-entering"));
      });
      return null;
    }).catch(() => {
      if (mine !== turns) return;
      if (url.href === window.location.href) window.location.reload();
      else window.location.href = url.href;
    });
  }

  const plain = (event) => !event.defaultPrevented && event.button === 0 &&
    !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

  doc.addEventListener("click", (event) => {
    if (closest(event.target, "#menuToggle")) {
      setMenu(!menuOpen());
      return;
    }
    // The button at the end of a page opens the menu too.
    if (closest(event.target, "[data-menu-open]")) {
      setMenu(true);
      return;
    }
    const link = closest(event.target, "a[href]");
    if (!link || !plain(event)) return;
    if (link.classList.contains("skip-link")) {
      event.preventDefault();
      doc.querySelector("main").focus();
      window.scrollTo(0, 0);
      return;
    }
    if (link.classList.contains("item__media")) {
      event.preventDefault();
      viewer.openLink(link);
      return;
    }
    const url = internal(link);
    if (!url) return;
    event.preventDefault();
    if (address(url) === shown && !body.classList.contains("is-leaving")) {
      // Already here: back to the top of it.
      setMenu(false);
      window.scrollTo({ top: 0, behavior: calm() ? "auto" : "smooth" });
      return;
    }
    if (deck.intercept(link, event)) return;
    navigate(url, true, event.clientX || undefined, event.clientY || undefined);
  });

  ["pointerover", "pointerdown", "focusin"].forEach((type) => {
    doc.addEventListener(type, (event) => {
      const link = closest(event.target, "a[href]");
      const url = link && !link.classList.contains("skip-link") ? internal(link) : null;
      if (url && address(url) !== shown) fetchPage(url).catch(() => {});
    }, { passive: true });
  });

  doc.addEventListener("keydown", (event) => {
    if (viewer.key(event)) return;
    if (event.key === "Escape" && menuOpen()) setMenu(false);
  });

  window.addEventListener("popstate", (event) => {
    const here = new URL(window.location.href);
    if (viewer.popped() && address(here) === shown) return;
    if (address(here) === shown && !body.classList.contains("is-leaving")) {
      // Another step of the same page, a #fragment for one: only its place.
      step = (window.history.state && window.history.state.step) || step;
      return;
    }
    navigate(here, false, undefined, undefined, event.hasUAVisualTransition);
  });

  // Back to a page the browser has kept as it was left: it may have been left
  // half faded out, on the way to a page that then did not load.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) body.classList.remove("is-leaving", "is-entering");
  });

  if (places[step] && !window.location.hash) window.scrollTo(0, places[step]);
  initPage();
})();
