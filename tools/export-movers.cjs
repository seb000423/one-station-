// node tools/export-movers.cjs <playwright-core> <temporary directory> [local three.js GLTFExporter.js]
const fs = require('node:fs'), path = require('node:path');
const [, , pw, out, three, exporter] = process.argv;
const cdn = 'https://cdn.jsdelivr.net/npm/three@0.147.0/';

(async () => {
  const { chromium } = require(path.resolve(pw));
  const browser = await chromium.launch({ channel: process.env.MOVER_BROWSER || 'msedge' });
  try {
    const page = await browser.newPage();
    await page.addScriptTag(three ? { path: three } : { url: cdn + 'build/three.min.js' });
    await page.addScriptTag(exporter ? { path: exporter } : { url: cdn + 'examples/js/exporters/GLTFExporter.js' });
    await page.addScriptTag({ path: path.resolve(__dirname, '../js/one-library.js') });
    fs.mkdirSync(out, { recursive: true });
    for (const name of ['forklift', 'cart']) {
      const data = await page.evaluate(async name => {
        const root = name === 'forklift' ? OneLibrary.special.mover(name, {}) :
          OneLibrary.FACTORY.cart.build({ variant: 'product', levels: 4, cols: 2, rows: 4, fill: 0 });
        root.name = name;
        root.traverse(m => {
          if (!m.isMesh) return;
          const role = m.material.userData.role;
          if (!role) throw Error('Missing role');
          m.material.name = role;
          // Keep each rigid assembly in its own local space for the AO pass.
          m.updateMatrix();
          m.geometry.applyMatrix4(m.matrix);
          m.userData.shape = m.geometry.type;
          m.position.setScalar(0);
          m.quaternion.identity();
          m.updateMatrix();
        });
        const buf = await new Promise((ok, fail) => new THREE.GLTFExporter().parse(root, ok, fail, { binary: true, trs: true }));
        return Array.from(new Uint8Array(buf));
      }, name);
      fs.writeFileSync(path.join(out, name + '.glb'), Buffer.from(data));
      console.log(name, data.length);
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
