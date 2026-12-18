#!/usr/bin/env node
// Procura segredos no repositório. Imprime só `arquivo:linha`, nunca o trecho achado.
// Mesma regra da varredura da API, com as pastas geradas da web fora da busca.
// Uso: node scripts/scan-secrets.mjs [--root <pasta>] | node scripts/scan-secrets.mjs --self-test
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';

const SKIP = new Set(['node_modules', '.next', 'out', 'dist', 'coverage', 'test-results', 'playwright-report', 'graphify-out', '.dev', '.git', '.yarn', '.expo', 'dist-android', 'dist-web']);

const strong = [
  /sk-or-v1-[A-Za-z0-9]{20,}/,
  /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /AKIA[0-9A-Z]{16}/,
  /gh[pous]_[A-Za-z0-9]{30,}/,
];
// Atribuição com valor literal. Valor que começa com $ (variável ou substituição de comando) não é segredo escrito.
const assign = /(PASSWORD|SECRET|API_KEY|TOKEN)\s*=\s*["']?(?!\$)[^\s#"']{8,}/;
const binary = /\.(png|jpe?g|gif|ico|webp|svg|woff2?|ttf|pdf|lock)$/i;
// Testes e o modelo de ambiente usam valores fictícios de propósito; só os padrões fortes valem neles.
const isTestFile = (f) => f === '.env.example' || f.startsWith('e2e/') || /\.spec\.(ts|tsx|mjs)$/.test(f) || f.startsWith('src/test/');

function files(root, useGit) {
  if (useGit && existsSync(join(root, '.git'))) {
    try {
      const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' });
      const list = out.split('\n').filter(Boolean);
      if (list.length) return list.filter((f) => existsSync(join(root, f)));
    } catch { /* sem git: percorre a árvore */ }
  }
  const acc = [];
  const walk = (d) => {
    for (const n of readdirSync(d)) {
      if (SKIP.has(n)) continue;
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else acc.push(relative(root, p));
    }
  };
  walk(root);
  return acc;
}

export function scan(root, useGit = false) {
  const hits = [];
  for (const f of files(root, useGit)) {
    if (binary.test(f) || f === 'yarn.lock') continue;
    if (f.split('/').some((part) => SKIP.has(part))) continue;
    let text;
    try { text = readFileSync(join(root, f), 'utf8'); } catch { continue; }
    const skipAssign = isTestFile(f);
    text.split('\n').forEach((line, i) => {
      if (strong.some((r) => r.test(line)) || (!skipAssign && assign.test(line))) hits.push(`${f}:${i + 1}`);
    });
  }
  return hits;
}

function selfTest() {
  const tmp = mkdtempSync(join(tmpdir(), 'evo-sec-'));
  const put = (p, c) => { mkdirSync(dirname(join(tmp, p)), { recursive: true }); writeFileSync(join(tmp, p), c); };
  try {
    put('src/ok.ts', 'export const a = 1;\n');
    put('scripts/ok.sh', 'PASSWORD=$(openssl rand -hex 16)\nexport API_KEY="$OUTRA_VARIAVEL"\n');
    put('src/x.spec.ts', `const ${['SESSION_SECRET', "'valor-de-teste-123'"].join('=')};\n`);
    put('.next/cache/gerado.js', `const k='${['sk', 'or', 'v1', 'b'.repeat(30)].join('-')}';\n`);
    if (scan(tmp).length !== 0) throw new Error(`árvore limpa reprovada: ${scan(tmp).join(' | ')}`);
    // Valores montados em partes: não são segredos reais.
    put('src/chave.ts', `const a = 1;\nconst k = '${['sk', 'or', 'v1', 'a'.repeat(30)].join('-')}';\n`);
    put('Dockerfile', `ENV ${['WEB_SHARED_SECRET', 'umvalorliteral123'].join('=')}\n`);
    put('src/y.spec.ts', `const t = '${['gh', 'p_'].join('') + 'c'.repeat(36)}';\n`);
    const r = scan(tmp).sort();
    const want = ['Dockerfile:1', 'src/chave.ts:2', 'src/y.spec.ts:1'];
    if (JSON.stringify(r) !== JSON.stringify(want)) throw new Error(`esperava ${want.join(', ')}; achei ${r.join(', ')}`);
    console.log('scan-secrets self-test ok');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[2] === '--self-test') {
  selfTest();
} else if (import.meta.url === `file://${process.argv[1]}`) {
  const rootArg = process.argv.indexOf('--root');
  const root = resolve(rootArg > 0 ? process.argv[rootArg + 1] : new URL('..', import.meta.url).pathname);
  const hits = scan(root, rootArg < 0);
  if (hits.length) { console.error(hits.join('\n')); console.error('scan-secrets REPROVADO'); process.exit(1); }
  console.log('scan-secrets: ok');
}
