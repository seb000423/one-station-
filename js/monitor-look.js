// ONE MONITOR: the realistic look of the realvirtual view, set through the viewer's own renderer (its lit mode, hall HDRI, soft
// shadows, ambient occlusion, bloom, floor mirror) plus surface detail its materials do not carry: a pale grey polished floor that
// mirrors the machines, and fine grain, smudges and brush marks on paint and metal, from one tileable texture made here.
//   MonitorLook.apply(viewer, { area })   area = { x, z, width, depth } of the factory floor (m), or null = around the model
(() => {
  'use strict';
  const N = 512;
  // tileable value noise → RG = slope of a fine grain, B = smudges, A = streaks along u
  let px = null;
  function detail() {
    if (px) return px;
    const rnd = (x, y, s) => { const h = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453; return h - Math.floor(h); };
    const grid = (fx, fy, s) => { const g = new Float32Array(fx * fy); for (let y = 0; y < fy; y++) for (let x = 0; x < fx; x++) g[y * fx + x] = rnd(x, y, s);
      return (u, v) => { const X = u * fx, Y = v * fy, xi = X | 0, yi = Y | 0; let a = X - xi, b = Y - yi; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
        const x0 = xi % fx, x1 = (xi + 1) % fx, y0 = (yi % fy) * fx, y1 = ((yi + 1) % fy) * fx; return (g[y0 + x0] * (1 - a) + g[y0 + x1] * a) * (1 - b) + (g[y1 + x0] * (1 - a) + g[y1 + x1] * a) * b; }; };
    const h1 = grid(64, 64, 1), h2 = grid(170, 170, 2), s1 = grid(4, 4, 3), s2 = grid(9, 9, 4), s3 = grid(23, 23, 5), t1 = grid(3, 256, 6), t2 = grid(7, 128, 7);
    const H = new Float32Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) H[y * N + x] = h1(x / N, y / N) * 0.65 + h2(x / N, y / N) * 0.35;
    px = new Uint8Array(N * N * 4); const b = v => Math.max(0, Math.min(255, Math.round(v * 255)));
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const u = x / N, v = y / N, i = (y * N + x) * 4;
      px[i] = b(0.5 + (H[y * N + (x + 1) % N] - H[y * N + (x + N - 1) % N])); px[i + 1] = b(0.5 + (H[((y + 1) % N) * N + x] - H[((y + N - 1) % N) * N + x]));
      px[i + 2] = b(s1(u, v) * 0.5 + s2(u, v) * 0.32 + s3(u, v) * 0.18); px[i + 3] = b(t1(u, v) * 0.6 + t2(u, v) * 0.4); }
    return px;
  }
  // the viewer's three classes are not exported: a texture of its own kind is made from one of its objects
  function texture(Tex) { const t = new Tex(); t.isDataTexture = true; t.image = { data: detail(), width: N, height: N }; t.wrapS = t.wrapT = 1000; t.magFilter = 1006; t.minFilter = 1008; t.generateMipmaps = true; t.flipY = false; t.unpackAlignment = 1; t.anisotropy = 8; t.needsUpdate = true; return t; }

  const HEAD = 'uniform sampler2D uDet, uMir; uniform float uMirOn, uCalm; varying vec4 vMir; varying vec3 vDet; varying vec3 vDetN; varying vec3 vWpos;\n';
  const VERT = s => s.replace('#include <common>', '#include <common>\nvarying vec3 vDet; varying vec3 vDetN; varying vec3 vWpos; varying vec4 vMir; uniform mat4 uMirM; uniform vec3 uMirP;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>
vDet = position * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz)); vDetN = normal; vWpos = (modelMatrix * vec4(position, 1.0)).xyz; vMir = uMirM * vec4((vWpos.x - uMirP.x) / uMirP.z, (uMirP.y - vWpos.z) / uMirP.z, 0., 1.);`);
  const FRES = '(.36 + .56 * pow(1. - clamp(V.y, 0., 1.), 2.5))'; // how much the floor mirrors at the angle it is seen from: the machines show in it from above too
  // the mirror at uv: four taps a hair apart take the glassy edge off, and a little more contrast shows pale machines on the pale floor
  const MIRC = uv => `max(vec3(.5) + ((texture2D(uMir, ${uv} + vec2(.0011, .0004)).rgb + texture2D(uMir, ${uv} + vec2(-.0004, .0011)).rgb + texture2D(uMir, ${uv} - vec2(.0011, .0004)).rgb + texture2D(uMir, ${uv} + vec2(.0004, -.0011)).rgb) * .25 - vec3(.5)) * 1.25, vec3(0.))`;
  // painted steel: orange-peel grain, hand marks, a little dirt near the floor · bare metal: brush marks. Sized in metres on the object
  // itself, so it stays put on a moving machine; seen along the axis the face points to
  function surface(m, det, U) {
    if (!m.isMeshStandardMaterial || m.userData.oneLook || m.transparent) return; m.userData.oneLook = true;
    const was = m.onBeforeCompile, key = m.customProgramCacheKey ? m.customProgramCacheKey() : '';
    m.onBeforeCompile = function (s, r) { if (was) was.call(m, s, r); Object.assign(s.uniforms, U, { uDet: { value: det }, uCalm: { value: /emergency|e_?stop|lamp|led|signal/i.test(m.name) ? 0 : 0.5 } }); s.vertexShader = VERT(s.vertexShader);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + HEAD + 'uniform mat3 normalMatrix;')
        .replace('#include <color_fragment>', `#include <color_fragment>
vec3 dAx = abs(vDetN); vec3 dU, dV; vec2 dP;
if (dAx.y >= dAx.x && dAx.y >= dAx.z) { dP = vDet.xz; dU = vec3(1., 0., 0.); dV = vec3(0., 0., 1.); } else if (dAx.x >= dAx.z) { dP = vDet.zy; dU = vec3(0., 0., 1.); dV = vec3(0., 1., 0.); } else { dP = vDet.xy; dU = vec3(1., 0., 0.); dV = vec3(0., 1., 0.); }
float dPaint = step(vWpos.y, .035) * step(.9, dAx.y); vec3 dDx = dFdx(vDet), dDy = dFdy(vDet); vec2 dGx = dU.x > .5 ? (dV.z > .5 ? dDx.xz : dDx.xy) : dDx.zy, dGy = dU.x > .5 ? (dV.z > .5 ? dDy.xz : dDy.xy) : dDy.zy;
vec4 dFine = textureGrad(uDet, dP * 2.2, dGx * 2.2, dGy * 2.2), dBig = textureGrad(uDet, dP * .42 + .37, dGx * .42, dGy * .42);
float dSm = dBig.b * .6 + dFine.b * .4 - .5;
if (vWpos.y < .06 && distance(diffuseColor.rgb, vec3(.1176, .1176, .1412)) < .006) discard; // a saved station's own dark floor slab: the concrete floor shows instead
diffuseColor.rgb = diffuseColor.rgb / (1. + .55 * max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b) * max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b)) * (1. + dSm * .05);
{ float dMx = max(max(diffuseColor.r, diffuseColor.g), diffuseColor.b), dMn = min(min(diffuseColor.r, diffuseColor.g), diffuseColor.b), dL = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(mix(dL, dMx, .45)), uCalm * (1. - dPaint) * (1. - .8 * smoothstep(.2, .5, min(diffuseColor.r, diffuseColor.g) - diffuseColor.b)) * smoothstep(.02, .5, dMx - dMn)); diffuseColor.rgb = max(diffuseColor.rgb, vec3(.016, .017, .018)); diffuseColor.rgb *= mix(vec3(1.), vec3(1., .99, .955), smoothstep(.25, .5, dMn));
  // paint on the floor in ONE SIMULATION's colours: walkways pale grey-green, lines near white
  vec3 dC = diffuseColor.rgb; float dWalk = step(1.25 * dC.r, dC.g) * step(1.1 * dC.b, dC.g), dLine = (1. - dWalk) * step(.2, min(dC.r, dC.g));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.415, .455, .447), dPaint * dWalk); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.738, .761, .791), dPaint * dLine); }
float dDirt = smoothstep(.45, 0., vWpos.y) * smoothstep(.35, .75, dBig.b); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.62, .58, .52), dDirt * .15);`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
metalnessFactor *= .22; roughnessFactor = clamp(roughnessFactor + dSm * mix(.26, .12, metalnessFactor) + (dFine.a - .5) * .2 * metalnessFactor + dDirt * .08, .07, 1.);`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ vec2 dN = (dFine.rg - .5) * mix(.10, .05, metalnessFactor); normal = normalize(normal - normalMatrix * (dU * dN.x + dV * dN.y) / max(length(normalMatrix[0]), 1e-6)); }`)
        // seen edge-on, the surroundings' reflection turns neutral and stays below white (thin plates would glow pink otherwise)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
{ vec3 dS = reflectedLight.indirectSpecular; float dG = dot(dS, vec3(.2126, .7152, .0722)); reflectedLight.indirectSpecular = mix(dS, vec3(dG), .75) / (1. + 1.6 * dG); }`)
        // what is painted on the floor (lines, walkways) mirrors like the floor around it
        .replace('#include <opaque_fragment>', `if (dPaint > .5 && uMirOn > .5 && vMir.w > 0.) { vec3 V = normalize(cameraPosition - vWpos); outgoingLight = mix(outgoingLight, ${MIRC('vMir.xy / vMir.w')}, clamp(${FRES}, 0., .7)); }
if (dPaint > .5 && uMirOn < -.5) { vec3 V = normalize(cameraPosition - vWpos); outgoingLight = mix(outgoingLight, vec3(.723, .723, .738), clamp(${FRES}, 0., .7)); }\n#include <opaque_fragment>`); };
    m.customProgramCacheKey = () => key + '|one-look-7'; m.needsUpdate = true;
  }

  // the floor: pale neutral grey as in ONE SIMULATION, polished, the same outside the factory (saw cuts every 6 m, blotches, worn sheen, a mirror that is clearer at a flat
  // angle and breaks up where the floor is worn), dark ground outside it that runs into the backdrop
  function floor(v, det, A) {
    const g = v.groundMesh, Std = v.__oneStd; if (!g || !Std) return null; const m = new Std(), M = v.__oneMirU;
    m.name = 'one_floor'; m.color.set(0xffffff); m.roughness = 0.5; m.metalness = 0; m.polygonOffset = true; m.polygonOffsetFactor = 1; m.polygonOffsetUnits = 8; m.userData.oneLook = true;
    const U = { uDet: { value: det }, uArea: { value: [A.x, A.z, A.width / 2, A.depth / 2] }, uBack: { value: m.color.clone().set(0xdddddf) },
      uMir: M.uMir, uMirM: M.uMirM, uMirOn: M.uMirOn };
    m.onBeforeCompile = s => { Object.assign(s.uniforms, U);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWpos; varying vec4 vMir; uniform mat4 uMirM;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWpos = (modelMatrix * vec4(position, 1.0)).xyz; vMir = uMirM * vec4(position, 1.0);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uDet, uMir; uniform vec4 uArea; uniform vec3 uBack; uniform float uMirOn; varying vec3 vWpos; varying vec4 vMir;\nfloat fIn, fCut, fBlot, fWear; vec2 fGr;')
        .replace('#include <color_fragment>', `#include <color_fragment>
{ vec2 p = vWpos.xz; vec2 q = abs(p - uArea.xy) - uArea.zw; float o = max(q.x, q.y); fIn = 1. - smoothstep(-.01, .01, o);
vec4 a = texture2D(uDet, p / 13.), b = texture2D(uDet, p / 3.1 + .31), c = texture2D(uDet, p / .55), w = texture2D(uDet, vec2(p.x + p.y * .4, p.y - p.x * .4) / 37. + .7);
fBlot = a.b * .55 + b.b * .3 + c.b * .15; fWear = smoothstep(.38, .72, w.b * .6 + a.b * .4); fGr = (c.rg - .5) + (b.rg - .5) * .5;
vec2 j = abs(fract((p - uArea.xy + uArea.zw) / 6. + .5) - .5) * 6., fw = fwidth(p) + 1e-4; vec2 cut = 1. - smoothstep(vec2(.004), vec2(.004) + fw * 1.2, j); cut *= min(vec2(1.), .012 / fw); fCut = max(cut.x, cut.y);
vec3 inC = mix(vec3(.500, .502, .506), vec3(.535, .537, .541), fBlot) * (1. - .10 * fCut) * (1. - .04 * fWear) * (.985 + .03 * c.b);
vec3 outC = vec3(.518, .520, .524);
diffuseColor.rgb = mix(outC, inC, fIn); }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(.6, clamp(.28 + (fBlot - .5) * .08 + fWear * .05 + fCut * .4, .16, .9), fIn);')
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + (viewMatrix * vec4(fGr.x, 0., fGr.y, 0.)).xyz * .05);')
        .replace('#include <opaque_fragment>', `
if (uMirOn > .5 && vMir.w > 0.) { vec3 V = normalize(cameraPosition - vWpos); float F = ${FRES}; float gl = (1. - .25 * fWear) * (1. - .5 * fCut);
  vec2 mu = vMir.xy / vMir.w + fGr * .003; outgoingLight = mix(outgoingLight, ${MIRC('mu')}, clamp(F * gl, 0., .7)); }
else if (uMirOn < -.5) { vec3 V = normalize(cameraPosition - vWpos); outgoingLight = mix(outgoingLight, uBack, clamp(${FRES} * (1. - .25 * fWear) * (1. - .5 * fCut), 0., .7)); } // the corner picture of 따라가기: the backdrop in place of the mirror
{ vec2 q = max(abs(vWpos.xz - uArea.xy) - uArea.zw, 0.); outgoingLight = mix(outgoingLight, uBack, smoothstep(4., 45., length(q))); }
#include <opaque_fragment>`); };
    m.customProgramCacheKey = () => 'one-floor-6'; g.material = m; g.receiveShadow = true; g.visible = true; return U;
  }

  // the routes' own colours (js/one-scene.js: 1aa7c2, 6fb03f), as they come through the model file
  const routeColor = c => [[26, 167, 194], [111, 176, 63]].some(q => { const near = f => [c.r, c.g, c.b].every((x, i) => Math.abs(x - f(q[i] / 255)) < 0.01); return near(x => x) || near(x => x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4)); });
  // what comes in later (another model) gets the same surfaces
  const dress = v => v.scene.traverse(x => { if (x.isMesh) for (const m of [].concat(x.material)) if (m && m.type === 'MeshBasicMaterial' && m.color && routeColor(m.color)) { m.userData.oneRoute = true; m.color.set(0x7f9fc6); m.transparent = true; m.opacity = 0.45; m.needsUpdate = true; } else if (m) surface(m, v.__oneDet, v.__oneMirU); });
  function apply(v, o = {}) {
    if (!v || !v.scene || !v.renderer || v.renderer.isWebGPURenderer) return false;
    let std = null; v.scene.traverse(x => { if (!std && x.isMesh) for (const m of [].concat(x.material)) if (m && m.type === 'MeshStandardMaterial' && m.name !== '__rvUberMaterial') { std = m; break; } });
    if (!std) return false; v.__oneStd = std.constructor;
    let Tex = null; if (v.dirLight) { const c = v.scene.environment || (v._checkerCanvas && v.groundMesh && v.groundMesh.material.map); if (c) { let P = c.constructor; while (Object.getPrototypeOf(P) && Object.getPrototypeOf(P).DEFAULT_IMAGE !== undefined && Object.getPrototypeOf(P).DEFAULT_ANISOTROPY !== undefined) P = Object.getPrototypeOf(P); Tex = P; } }
    if (!Tex) return false; const det = v.__oneDet || (v.__oneDet = texture(Tex));
    // light: the viewer's lit mode with its hall HDRI, one warm key light high at the side, little flat light
    v.renderMode = 'default'; v.toneMapping = 'neutral'; v.toneMappingExposure = 1.0;
    v.ambientColor = '#eceef2'; v.ambientLight.intensity = 0.55; const hemi = v.scene.getObjectByName('one_hemi'); if (hemi) hemi.intensity = 0.5;
    v.dirLightEnabled = true; v.dirLightColor = '#ffffff'; v.dirLight.intensity = 1.5; v.scene.environmentIntensity = 0.75;
    v.shadowEnabled = true; v.shadowIntensity = 0.6; v.shadowMapSize = 4096; v.shadowRadius = 5;
    v.aoMode = 'n8ao'; v.ssaoIntensity = 0.9; v.ssaoRadius = 0.035; v.bloomEnabled = true; v.bloomIntensity = 0.08; v.bloomThreshold = 1.2; v.bloomRadius = 0.5;
    v.reflectionEnabled = true; v.reflectionBlur = 0;
    if (v.scene.background && v.scene.background.isColor) v.scene.background.set(0xdddddf);
    const A = o.area || (() => { const s = v.groundMesh.scale.x * 200 / 6; return { x: v.groundMesh.position.x, z: v.groundMesh.position.z, width: s, depth: s }; })();
    if (!v.__oneMirU) { const R = v._groundReflector, g = v.groundMesh; v.__oneMirU = { uMir: R ? R.material.uniforms.tDiffuse : { value: null }, uMirM: R ? R.material.uniforms.textureMatrix : { value: g.matrixWorld }, uMirOn: { value: R ? 1 : 0 }, uMirP: { get value() { return [(R || g).position.x, (R || g).position.z, (R || g).scale.x]; } } }; }
    if (!v.__oneFloor) v.__oneFloor = floor(v, det, A); else v.__oneFloor.uArea.value = [A.x, A.z, A.width / 2, A.depth / 2];
    dress(v); if (!v.__oneOn && v.on) { v.__oneOn = true; v.on('model-loaded', () => setTimeout(() => dress(v), 0)); }
    // the occlusion pass arrives a moment later and would encode the colours a second time
    const pp = v._postProcessing; let n = 0; (function plain() { const a = pp && pp._n8aoPass; if (a) { a.configuration.gammaCorrection = false; a.configuration.halfRes = true; v.markRenderDirty(); } else if (n++ < 100) setTimeout(plain, 100); })();
    fitShadow(v); v.markRenderDirty(); v.markShadowsDirty(); easeOff(v); return true;
  }

  // the shadow map covers what is in view, not the whole factory: sharp shadows up close
  function fitShadow(v) {
    if (v.__oneShadow) return; v.__oneShadow = true; const L = v.dirLight, C = L.shadow.camera, V3 = L.position.constructor, dir = new V3(0.42, 1, 0.38).normalize(), t = new V3(); let last = '';
    L.shadow.bias = -0.0003; L.shadow.normalBias = 0.03;
    const fit = () => { const cam = v.camera, d = cam.position.distanceTo(v.controls.target), r = Math.min(110, Math.max(6, (cam.isOrthographicCamera ? Math.max(cam.right, cam.top) / cam.zoom : d * Math.tan(cam.fov * Math.PI / 360) * Math.max(1, cam.aspect)) * 1.5));
      const R = Math.pow(1.25, Math.ceil(Math.log(r) / Math.log(1.25))), g = R / 8; t.copy(v.controls.target); t.set(Math.round(t.x / g) * g, 0, Math.round(t.z / g) * g); const k = `${R}|${t.x}|${t.z}`;
      if (k !== last) { last = k; L.position.copy(t).addScaledVector(dir, R * 1.5 + 30); L.target.position.copy(t); L.target.updateMatrixWorld(); Object.assign(C, { left: -R, right: R, top: R, bottom: -R, near: 1, far: R * 3 + 60 }); C.updateProjectionMatrix(); }
      v.renderer.shadowMap.needsUpdate = true; };
    v._fitShadowToView = fit; v.controls.addEventListener('change', () => { const was = last; fit(); if (was !== last) v.markShadowsDirty(); });
  }
  // the floor mirror draws the scene a second time: at a share of its size, and only every nth frame. It is never switched off
  function mirror(v, size, every) {
    const R = v._groundReflector; if (!R || !R.getRenderTarget) return; const T = R.getRenderTarget(); if (!v.__oneMir) { v.__oneMir = { w: T.width, h: T.height, every: 1, n: 0 }; const draw = R.onBeforeRender; R.onBeforeRender = function (...a) { if (v.__oneMir.n++ % v.__oneMir.every === 0) draw.apply(this, a); }; }
    const M = v.__oneMir; M.every = every; T.setSize(Math.round(M.w * size), Math.round(M.h * size)); v.markRenderDirty();
  }
  // a slow graphics card: the costly parts are cut one at a time until it runs at 24 frames a second (two slow spells in a row: loading alone does not count)
  function easeOff(v) {
    if (v.__oneEase) return; v.__oneEase = true; const steps = [() => { mirror(v, 0.5, 1); }, () => { v.aoMode = 'off'; }, () => { v.shadowMapSize = 2048; v.maxDpr = 1; }, () => { mirror(v, 0.5, 3); }];
    let n = 0, t0 = 0, slow = 0; const w = v.renderer.domElement.ownerDocument.defaultView;
    const tick = now => { if (!steps.length || !MonitorLook.auto || !v.renderer.domElement.isConnected) return; w.requestAnimationFrame(tick);
      if (document.hidden) { t0 = 0; return; } if (!t0) { t0 = now; n = 0; return; } n++; if (now - t0 < 2500) return;
      slow = n / (now - t0) * 1000 < 24 ? slow + 1 : 0; if (slow > 1) { slow = 0; steps.shift()(); v.markRenderDirty(); v.markShadowsDirty(); } t0 = 0; };
    setTimeout(() => w.requestAnimationFrame(tick), 4000);
  }
  const MonitorLook = window.MonitorLook = { apply, auto: true };
})();
