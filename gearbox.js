/* The 3D model on the countershaft page: the shaft, in copper, inside its
 * gearbox, with or without the housing and the engine, turning in any gear.
 *
 * site.js loads this module when the stage comes into view and calls
 * mount(stage). Only then is the model fetched; until it stands, and wherever
 * it cannot (no WebGL, no connection), the stage shows a picture of it. What
 * mount() returns takes everything down again when the page changes.
 *
 * It draws only while the stage is on screen and something moves. A drag or
 * the arrow keys turn the view; the wheel and a finger moving up or down keep
 * scrolling the page.
 *
 * One unit of the model is 100 mm. Every part is a node named
 * "part__material" with its origin on its own axis, so it turns about x.
 */
import {
  Box3, Color, GLTFLoader, Group, Mesh, MeshBasicMaterial, MeshoptDecoder, MeshStandardMaterial,
  NeutralToneMapping, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Scene, Vector3, WebGLRenderer
} from "./assets/vendor/three.js";

// Speeds against the crankshaft; the sign is the sense of rotation about x.
const v = 22 / 33; // input gear 22 on gear 33 of the countershaft
const I = {
  eingangswelle: 1, kurbelwelle: 1, nockenwelle: 0.5, vorgelegewelle: -v,
  losrad_3: v * 26 / 29, losrad_2: v * 22 / 33, losrad_1: v * 13 / 47, zwischenrad: v * 13 / 20, losrad_r: -v * 13 / 40
};
// The output shaft in each gear.
const OUTPUT = { N: 0, 1: I.losrad_1, 2: I.losrad_2, 3: I.losrad_3, 4: 1, R: I.losrad_r };
// Where the sleeves stand in each gear: 3/4, 2 and 1/R. The model was
// exported in first gear.
const SLEEVES = ["34", "2", "1r"];
const SHIFT = { N: [0, 0, 0], 1: [0, 0, 0.1], 2: [0, -0.1, 0], 3: [0.1, 0, 0], 4: [-0.1, 0, 0], R: [0, 0, -0.1] };
const CRANK = 0.45; // crank radius and connecting rod
const ROD = 1.55;
const SLOWER = 45;  // times slower than the engine: at full speed nobody could follow a tooth

const HOUSING = ["gehaeuse_getriebe", "anbau_getriebe"];
const ENGINE = ["motor_fest", "kurbelwelle", "nockenwelle"]
  .concat(...[1, 2, 3, 4].map((i) => ["kolben_" + i, "pleuel_" + i]));
const ENGINE_HOUSING = ["gehaeuse_motor", "anbau_motor"];

const OPEN = { turn: 0.56, tilt: 0.34 }; // the first view, in radians
const NARROW = 0.85;                     // and its turn on a stage no wider than high: more along the shaft
const TILT = [-0.5, 1.3];
const FIELD = 26;                        // degrees, top to bottom
const ROOM = 0.86;                       // of the stage, for the model

// The studio the metal reflects: lamps on a dark ground, each x, y, z, width,
// height, brightness, all turned to the middle.
const DARK = 0.07;
const LAMPS = [
  [-3, 9, 4, 9, 6, 5.5],   // above, a little in front
  [9, 3, 2, 1.8, 9, 10],   // a strip on the right, for the edges
  [-9, 2, 5, 3, 8, 4],     // a softer one on the left
  [3, 1, 10, 9, 1.6, 2.6], // low in front
  [6, -7, 5, 8, 2, 1.2],   // a trace from below
  [0, 5, -9, 12, 1.5, 7]   // behind: a rim along the top
];

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const whole = (x) => Math.round(Math.abs(x)).toLocaleString("de-AT");

export function mount(stage) {
  const view = stage.querySelector(".model__view");
  const box = stage.querySelector(".model__stage");
  const note = stage.querySelector("[role='status']");
  const progress = stage.querySelector("[data-progress]");
  const bar = stage.querySelector(".model__bar");
  const gears = Array.from(stage.querySelectorAll("[data-gear]"));
  const slider = stage.querySelector("[data-speed]");
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const listeners = new AbortController();
  const on = (target, type, run, options) =>
    target.addEventListener(type, run, Object.assign({ signal: listeners.signal }, options));

  let gone = false;     // the page has changed
  let frame = 0;
  let last = 0;
  let inView = false;
  let stale = true;     // something changed since the last picture
  let gear = "1";
  let turning = !calm;
  let housing = false;
  let engine = false;
  let crank = 0;        // angles, in radians
  let output = 0;
  let hand = null;      // the pointer that holds the model, and where it is
  let turned = false;   // by the visitor; until then the view goes with the shape of the stage
  const eye = { turn: OPEN.turn, tilt: OPEN.tilt, far: 0, at: new Vector3() };
  const goal = { turn: OPEN.turn, tilt: OPEN.tilt, far: 0, at: new Vector3() };
  const sleeve = SHIFT[gear].slice();
  const parts = {};     // part name -> its nodes
  let points = [];      // the outlines of all that is shown

  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas: view, antialias: true, alpha: true });
  } catch (error) {
    fail("Für das 3D-Modell fehlt diesem Browser WebGL.");
    return () => {};
  }
  renderer.toneMapping = NeutralToneMapping;

  const scene = new Scene();
  const camera = new PerspectiveCamera(FIELD, 1, 0.1, 200);
  const world = new Group();
  world.rotation.x = -Math.PI / 2; // in the CAD model z points up
  scene.add(world);
  light();

  function light() {
    const studio = new Scene();
    studio.background = new Color(DARK, DARK, DARK);
    LAMPS.forEach(([x, y, z, w, h, bright]) => {
      const lamp = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(bright, bright, bright) }));
      lamp.position.set(x, y, z);
      lamp.lookAt(0, 0, 0);
      studio.add(lamp);
    });
    const maker = new PMREMGenerator(renderer);
    if (scene.environment) scene.environment.dispose();
    scene.environment = maker.fromScene(studio, 0.02).texture;
    maker.dispose();
    studio.children.forEach((lamp) => {
      lamp.geometry.dispose();
      lamp.material.dispose();
    });
  }

  // The words are read out by a screen reader, the figure beside them is not:
  // it changes all the time.
  function say(words, figure = "") {
    if (note.textContent !== words) note.textContent = words;
    progress.textContent = figure;
  }

  // The picture stays, without the controls.
  function fail(words) {
    say(words);
    stage.classList.add("is-still");
  }

  const each = (name, run) => (parts[name] || []).forEach(run);

  // ------------------------------------------------------------------ model
  say("3D-Modell wird geladen …");
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  loader.load(stage.getAttribute("data-file"), (file) => {
    if (gone) return;
    const glass = new MeshStandardMaterial({
      color: 0x9fb2bf, metalness: 0.1, roughness: 0.4, transparent: true, opacity: 0.16, depthWrite: false
    });
    file.scene.children.slice().forEach((node) => {
      const name = node.name.split("__")[0];
      node.userData.x = node.position.x;
      node.userData.z = node.position.z;
      if (name.startsWith("gehaeuse")) {
        node.traverse((mesh) => {
          if (!mesh.isMesh) return;
          mesh.material = glass;
          mesh.renderOrder = 2;
        });
      }
      (parts[name] = parts[name] || []).push(node);
      world.add(node);
    });
    world.updateMatrixWorld(true);
    world.children.forEach((node) => { node.userData.outline = outline(node); });
    show();
    shift(gear);
    size();
    // Where the browser can, the shaders are made ready beside the page, which
    // goes on scrolling.
    const beside = renderer.extensions.has("KHR_parallel_shader_compile");
    Promise.resolve(beside && renderer.compileAsync(scene, camera)).catch(() => {}).then(() => {
      if (gone) return;
      draw();
      say("");
      bar.disabled = false;
      stage.classList.add("is-ready");
    });
  }, (event) => {
    if (gone || !event.total) return;
    say("3D-Modell wird geladen …", Math.min(100, Math.round(event.loaded / event.total * 100)) + "\u00a0%");
  }, () => {
    if (!gone) fail("Das 3D-Modell konnte nicht geladen werden.");
  });

  // Which parts are there: the gearbox always, the rest as chosen.
  function show() {
    HOUSING.forEach((name) => each(name, (node) => { node.visible = housing; }));
    ENGINE.forEach((name) => each(name, (node) => { node.visible = engine; }));
    ENGINE_HOUSING.forEach((name) => each(name, (node) => { node.visible = engine && housing; }));
    points = [].concat(...world.children.filter((node) => node.visible).map((node) => node.userData.outline));
    aim();
  }

  function shift(to) {
    gear = to;
    gears.forEach((button) => button.setAttribute("aria-pressed", String(button.getAttribute("data-gear") === to)));
    read();
  }

  // The speeds beside the slider, in 1/min.
  function read() {
    const n = Number(slider.value);
    stage.querySelector("[data-crankshaft]").textContent = whole(n);
    stage.querySelector("[data-shaft]").textContent = whole(n * v);
    stage.querySelector("[data-output]").textContent = whole(n * OUTPUT[gear]);
    stage.querySelector("[data-reverse]").hidden = gear !== "R";
    slider.setAttribute("aria-valuetext", whole(n) + " Umdrehungen pro Minute");
  }

  // Every part to its place for the present angles.
  function pose() {
    Object.keys(I).forEach((name) => each(name, (node) => { node.rotation.x = crank * I[name]; }));
    each("hauptwelle", (node) => { node.rotation.x = output; });
    SLEEVES.forEach((name, i) => {
      const x = sleeve[i] - SHIFT[1][i];
      each("muffe_" + name, (node) => {
        node.rotation.x = output;
        node.position.x = node.userData.x + x;
      });
      each("gabel_" + name, (node) => { node.position.x = node.userData.x + x; });
    });
    // Pistons 1 and 4 are at the top when 2 and 3 are at the bottom.
    for (let i = 1; i <= 4; i += 1) {
      const start = i === 2 || i === 3 ? Math.PI : 0;
      const y = -CRANK * Math.sin(crank + start);
      const z = CRANK * Math.cos(crank + start);
      const lift = z + Math.sqrt(ROD * ROD - y * y) - CRANK * Math.cos(start) - ROD;
      each("pleuel_" + i, (node) => {
        node.position.y = y;
        node.position.z = z;
        node.rotation.x = Math.asin(y / ROD);
      });
      each("kolben_" + i, (node) => { node.position.z = node.userData.z + lift; });
    }
  }

  // ----------------------------------------------------------------- camera
  const home = () => ({ turn: camera.aspect > 1.3 ? OPEN.turn : NARROW, tilt: OPEN.tilt });

  // From the model to the camera, for a view.
  const toward = (turn, tilt) =>
    new Vector3(Math.sin(turn) * Math.cos(tilt), Math.sin(tilt), Math.cos(turn) * Math.cos(tilt));

  // The same with what is right and up on the stage, and how far a point may be
  // from its middle, for every unit it is away from the camera.
  function frameOf(view) {
    const back = toward(view.turn, view.tilt);
    const right = new Vector3(0, 1, 0).cross(back).normalize();
    const high = Math.tan(FIELD * Math.PI / 360) * ROOM;
    return { back, right, up: back.clone().cross(right), high, wide: high * camera.aspect };
  }

  // Points all over a part, enough to tell how much room it takes. The parts
  // turn about their own axes and hardly move: it stays the same.
  function outline(node) {
    const points = [];
    node.traverse((mesh) => {
      if (!mesh.isMesh) return;
      const position = mesh.geometry.getAttribute("position");
      const next = Math.max(1, Math.floor(position.count / 160));
      for (let i = 0; i < position.count; i += next) {
        points.push(new Vector3().fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld));
      }
    });
    return points;
  }

  // Where to look and from how far, so that all that is shown fills the stage
  // in the first view: found in a few rounds, from the outlines of the parts.
  let nearest = 0;

  function aim() {
    if (!points.length) return;
    const all = new Box3().setFromPoints(points);
    const { back, right, up, high, wide } = frameOf(home());
    const at = all.getCenter(goal.at);
    const from = new Vector3();
    nearest = 4 * all.getSize(from).length();
    for (let round = 0; round < 6; round += 1) {
      let [left, rightmost, low, top] = [Infinity, -Infinity, Infinity, -Infinity];
      points.forEach((point) => {
        from.copy(point).sub(at);
        const depth = nearest - from.dot(back);
        const x = from.dot(right) / depth;
        const y = from.dot(up) / depth;
        left = Math.min(left, x);
        rightmost = Math.max(rightmost, x);
        low = Math.min(low, y);
        top = Math.max(top, y);
      });
      at.addScaledVector(right, (left + rightmost) / 2 * nearest).addScaledVector(up, (low + top) / 2 * nearest);
      nearest *= Math.max((rightmost - left) / 2 / wide, (top - low) / 2 / high);
    }
    stepBack();
    stale = true;
  }

  // Seen from another side it may need more room: then from further away, so
  // that it is never cut off, least of all on a narrow stage.
  function stepBack() {
    const { back, right, up, high, wide } = frameOf(goal);
    const from = new Vector3();
    goal.far = points.reduce((far, point) => {
      from.copy(point).sub(goal.at);
      return Math.max(far, from.dot(back) + Math.max(Math.abs(from.dot(right)) / wide, Math.abs(from.dot(up)) / high));
    }, nearest);
  }

  // The view that is asked for.
  function look(turn, tilt) {
    turned = true;
    goal.turn = turn;
    goal.tilt = clamp(tilt, TILT[0], TILT[1]);
    stepBack();
  }

  function size() {
    const w = box.clientWidth;
    const h = box.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * sharp);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (!turned) {
      Object.assign(goal, home());
      Object.assign(eye, home());
    }
    aim();
    eye.far = goal.far;
    eye.at.copy(goal.at);
  }

  // ---------------------------------------------------------------- drawing
  // On a device that cannot keep up the sky behind the page rests first; if
  // that is not enough, the model is drawn less sharply. Where that makes it no
  // faster it is sharp again and stays so: a phone that saves power shows 30
  // pictures a second, however little they cost.
  let sharp = 1;
  let average = 16;
  let slow = 0;
  let skyRests = false;
  let tried = 0;        // how long a picture took before it was made less sharp
  let settled = false;

  function keepUp(ms) {
    if (settled) return;
    average += (Math.min(ms, 200) - average) * 0.08;
    slow = average > 26 ? slow + 1 : Math.max(0, slow - 2);
    if (slow < 40) return;
    slow = 0;
    if (!skyRests) {
      skyRests = true;
      sky(true);
    } else if (tried && average > tried * 0.9) {
      settled = true;
      sharp = Math.min(1, sharp / 0.75);
      size();
    } else if (sharp > 0.5) {
      tried = average;
      sharp = Math.max(0.5, sharp * 0.75);
      size();
    } else settled = true;
  }

  function sky(rest) {
    if (window.EKField) window.EKField.rest(rest);
  }

  // One step towards a goal; true while there is still some way to go.
  function ease(from, to, part) {
    return Math.abs(to - from) < 0.0004 ? to : from + (to - from) * part;
  }

  const state = () => [eye.turn, eye.tilt, eye.far, eye.at.x, eye.at.y, eye.at.z].concat(sleeve);

  function step(dt) {
    const soft = calm ? 1 : 1 - Math.exp(-dt * 11);
    const slowly = calm ? 1 : 1 - Math.exp(-dt * 5);
    const before = state();
    eye.turn = ease(eye.turn, goal.turn, soft);
    eye.tilt = ease(eye.tilt, goal.tilt, soft);
    eye.far = ease(eye.far, goal.far, hand ? soft : slowly);
    ["x", "y", "z"].forEach((axis) => { eye.at[axis] = ease(eye.at[axis], goal.at[axis], slowly); });
    SHIFT[gear].forEach((x, i) => { sleeve[i] = ease(sleeve[i], x, soft); });
    if (turning) {
      const angle = Number(slider.value) / 60 * 2 * Math.PI / SLOWER * dt;
      crank += angle;
      output += angle * OUTPUT[gear];
    }
    return turning || state().some((x, i) => x !== before[i]);
  }

  function draw() {
    pose();
    camera.position.copy(toward(eye.turn, eye.tilt)).multiplyScalar(eye.far).add(eye.at);
    camera.lookAt(eye.at);
    renderer.render(scene, camera);
    stale = false;
  }

  // The menu and the picture viewer cover the stage. The viewer rests the sky
  // meanwhile and wakes it again: here it may have to go on resting.
  let hidden = false;

  function covered() {
    const now = document.documentElement.classList.contains("is-locked");
    if (hidden && !now && skyRests) sky(true);
    hidden = now;
    return now;
  }

  function loop(now) {
    frame = window.requestAnimationFrame(loop);
    const ms = now - last;
    if (ms < 10.4) return; // 60 to 90 frames a second are plenty
    last = now;
    if (covered() || !stage.classList.contains("is-ready")) return;
    const moving = step(Math.min(0.05, ms / 1000));
    if (!moving && !stale) return;
    if (moving) keepUp(ms);
    draw();
  }

  function run() {
    const go = inView && !document.hidden && !gone;
    if (go === Boolean(frame)) return;
    if (go) {
      last = window.performance.now();
      frame = window.requestAnimationFrame(loop);
    } else {
      window.cancelAnimationFrame(frame);
      frame = 0;
    }
    if (skyRests) sky(go);
  }

  const watcher = new IntersectionObserver((entries) => {
    inView = entries[entries.length - 1].isIntersecting;
    run();
  });
  watcher.observe(box);
  // Another size empties the canvas: it is drawn again before anyone sees it.
  const measure = new ResizeObserver(() => {
    size();
    if (stage.classList.contains("is-ready")) draw();
  });
  measure.observe(box);
  on(document, "visibilitychange", run);

  // The GPU can be taken away and given back: the light has to be made anew.
  on(view, "webglcontextrestored", () => {
    light();
    stale = true;
  });

  // --------------------------------------------------------------- controls
  on(bar, "click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.hasAttribute("data-gear")) {
      shift(button.getAttribute("data-gear"));
      return;
    }
    const state = button.getAttribute("aria-pressed") !== "true";
    button.setAttribute("aria-pressed", String(state));
    if (button.hasAttribute("data-turning")) turning = state;
    if (button.hasAttribute("data-housing")) housing = state;
    if (button.hasAttribute("data-motor")) engine = state;
    show();
  });
  on(slider, "input", read);
  stage.querySelector("[data-turning]").setAttribute("aria-pressed", String(turning));
  read();

  // A mouse or a pen drags the view any way; a finger moving sideways turns
  // it, one moving up or down scrolls the page (touch-action in site.css).
  on(view, "pointerdown", (event) => {
    if (event.button || hand) return;
    hand = { id: event.pointerId, x: event.clientX, y: event.clientY };
    view.setPointerCapture(event.pointerId);
    view.classList.add("is-held");
  });
  on(view, "pointermove", (event) => {
    if (!hand || event.pointerId !== hand.id) return;
    const reach = 5 / Math.max(320, box.clientWidth); // across the stage: 5 radians
    look(goal.turn - (event.clientX - hand.x) * reach, goal.tilt + (event.clientY - hand.y) * reach);
    hand.x = event.clientX;
    hand.y = event.clientY;
  });
  const release = (event) => {
    if (!hand || event.pointerId !== hand.id) return;
    hand = null;
    view.classList.remove("is-held");
  };
  on(view, "pointerup", release);
  on(view, "pointercancel", release);

  on(view, "keydown", (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const by = { ArrowLeft: [-0.2, 0], ArrowRight: [0.2, 0], ArrowUp: [0, 0.15], ArrowDown: [0, -0.15] }[event.key];
    if (by) look(goal.turn + by[0], goal.tilt + by[1]);
    else if (event.key === "Home") {
      look(home().turn, home().tilt);
      turned = false;
    } else return;
    event.preventDefault();
  });

  return () => {
    gone = true;
    run();
    listeners.abort();
    watcher.disconnect();
    measure.disconnect();
    scene.traverse((node) => {
      if (!node.isMesh) return;
      node.geometry.dispose();
      node.material.dispose();
    });
    if (scene.environment) scene.environment.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  };
}
