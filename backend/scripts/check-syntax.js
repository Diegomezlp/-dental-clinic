// Revisa que todos los archivos del servidor tengan la sintaxis correcta, sin ejecutarlos.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

function listJs(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' ? [] : listJs(full);
    return e.name.endsWith('.js') ? [full] : [];
  });
}

const root = path.resolve(__dirname, '..');
const files = listJs(path.join(root, 'src'));
let failed = 0;

for (const file of files) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (err) {
    failed++;
    console.error(`ERROR en ${path.relative(root, file)}\n${err.stderr}`);
  }
}

console.log(`${files.length - failed} de ${files.length} archivos con sintaxis correcta`);
process.exit(failed ? 1 : 0);
