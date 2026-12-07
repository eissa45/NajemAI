// Loads a TypeScript module from src/ for node:test without a build step.
// "@/x" resolves to src/x, as in tsconfig.json.
const fs = require('fs'), path = require('path'), vm = require('vm'), ts = require('typescript');
const SRC = path.join(__dirname, '..', 'src');

module.exports = function load(entry, globals = {}) {
  const cache = new Map();
  function resolve(file) {
    for (const candidate of [file, file + '.ts', file + '.tsx']) if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
    throw new Error('Cannot resolve ' + file);
  }
  function read(file) {
    file = resolve(path.resolve(file));
    if (cache.has(file)) return cache.get(file).exports;
    const mod = { exports: {} };
    cache.set(file, mod);
    const localRequire = name => {
      if (globals.moduleMocks && Object.prototype.hasOwnProperty.call(globals.moduleMocks, name)) return globals.moduleMocks[name];
      const target = name.startsWith('@/') ? path.join(SRC, name.slice(2)) : name.startsWith('.') ? path.resolve(path.dirname(file), name) : null;
      if (!target) return require(name);
      // JSON goes through esModuleInterop the way Next.js bundles it.
      if (target.endsWith('.json')) return { __esModule: true, default: JSON.parse(fs.readFileSync(target, 'utf8')) };
      return read(target);
    };
    const output = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    }).outputText;
    const { moduleMocks, ...rest } = globals;
    vm.runInNewContext(output, { require: localRequire, exports: mod.exports, module: mod, console, process, URL, AbortSignal, Response, Buffer, ...rest }, { filename: file });
    return mod.exports;
  }
  return read(path.join(SRC, entry));
};
