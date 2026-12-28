/**
 * Jest transformer for the few ESM-only packages in node_modules (parse5 8
 * and its adapters, used by cheerio). Compiles their `import`/`export` to
 * CommonJS so the CommonJS test runner can load them.
 */
const ts = require('typescript');

module.exports = {
  process(source, filename) {
    const out = ts.transpileModule(source, {
      fileName: filename,
      compilerOptions: {
        allowJs: true,
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    });
    return { code: out.outputText };
  },
};
