// Regera os tipos do contrato num arquivo temporário e compara com o arquivo versionado.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'evo-contract-'));
try {
  const out = join(dir, 'schema.d.ts');
  execFileSync(join('node_modules', '.bin', 'openapi-typescript'), ['contract/openapi.json', '-o', out], { stdio: 'pipe' });
  if (readFileSync(out, 'utf8') !== readFileSync('src/api/schema.d.ts', 'utf8')) {
    console.error('contrato: src/api/schema.d.ts está diferente de contract/openapi.json. Rode `yarn api:types`.');
    process.exitCode = 1;
  } else {
    console.log('contrato: ok');
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
