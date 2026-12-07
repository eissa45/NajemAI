// Copies the OCR engine into public/ocr so invoices are read with files served
// by this site: tesseract.js would otherwise fetch its worker, WebAssembly core
// and language data from a public CDN. Runs before `dev` and `build`.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = path.join(root, 'public', 'ocr');
const from = (...parts) => path.join(root, 'node_modules', ...parts);

const files = [
  [from('tesseract.js', 'dist', 'worker.min.js'), 'worker.min.js'],
  // tesseract.js picks the fastest core the browser supports; all use the LSTM engine.
  [from('tesseract.js-core', 'tesseract-core-lstm.wasm.js'), 'core/tesseract-core-lstm.wasm.js'],
  [from('tesseract.js-core', 'tesseract-core-simd-lstm.wasm.js'), 'core/tesseract-core-simd-lstm.wasm.js'],
  [from('tesseract.js-core', 'tesseract-core-relaxedsimd-lstm.wasm.js'), 'core/tesseract-core-relaxedsimd-lstm.wasm.js'],
  [from('@tesseract.js-data', 'ara', '4.0.0_best_int', 'ara.traineddata.gz'), 'lang/ara.traineddata.gz'],
  [from('@tesseract.js-data', 'eng', '4.0.0_best_int', 'eng.traineddata.gz'), 'lang/eng.traineddata.gz'],
];

for (const [source, target] of files) {
  const dest = path.join(out, target);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const fresh = fs.existsSync(dest) && fs.statSync(dest).size === fs.statSync(source).size;
  if (!fresh) fs.copyFileSync(source, dest);
}
console.log(`OCR assets ready in public/ocr (${files.length} files)`);
