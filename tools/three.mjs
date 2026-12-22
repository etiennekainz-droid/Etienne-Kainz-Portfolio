// What gearbox.js needs of three.js, and nothing else. This list becomes
// assets/vendor/three.js, one file the site serves itself:
//
//   npm install --no-save three@0.170.0 esbuild@0.24.0
//   npx esbuild tools/three.mjs --bundle --minify --format=esm --target=es2020 \
//     --legal-comments=inline --outfile=assets/vendor/three.js
//
// Its licences are in assets/vendor/LICENSES.txt.
export {
  Box3, Color, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, NeutralToneMapping,
  PerspectiveCamera, PlaneGeometry, PMREMGenerator, Scene, Vector3, WebGLRenderer
} from "three";
export { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
export { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
