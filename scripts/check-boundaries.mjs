// Reprova: (1) import do interior de outra área de `src/features/*` (só o `index.ts` da área é público);
// (2) import de `app/**` a partir de `src/features/**`.
// Uso: node scripts/check-boundaries.mjs [raiz]
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

const root = resolve(process.argv[2] ?? '.');
const features = join(root, 'src', 'features');
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*)(['"`])([^'"`]+)\1/g;

const files = existsSync(features)
  ? readdirSync(features, { recursive: true }).filter((f) => /\.[cm]?[jt]sx?$/.test(f)).map((f) => join(features, f))
  : [];

/** Caminho do alvo a partir da raiz, com `/`; `null` quando o import é de um pacote. */
function target(file, spec) {
  if (spec.startsWith('@/')) return relative(root, resolve(root, 'src', spec.slice(2))).split(sep).join('/');
  if (spec.startsWith('.')) return relative(root, resolve(dirname(file), spec)).split(sep).join('/');
  return null;
}

const errors = [];
for (const file of files) {
  const from = relative(root, file).split(sep).join('/');
  const area = relative(features, file).split(sep)[0];
  for (const [, , spec] of readFileSync(file, 'utf8').matchAll(IMPORT)) {
    const to = target(file, spec);
    if (to === null) continue;
    if (to === 'app' || to.startsWith('app/')) errors.push(`${from}: importa a rota "${spec}"`);
    const match = /^src\/features\/([^/]+)(?:\/(.+))?$/.exec(to);
    if (match && match[1] !== area && match[2] !== undefined && !/^index(\.[jt]sx?)?$/.test(match[2])) {
      errors.push(`${from}: importa o interior da área "${match[1]}" ("${spec}")`);
    }
  }
}

if (errors.length > 0) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`fronteiras: ok (${files.length} arquivos)`);
