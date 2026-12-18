import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Cadeia de suprimentos: instalação sem script, atualização semanal, dono dos caminhos sensíveis
// e auditoria que reprova achado alto. O vitest roda na raiz do repositório.
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');

describe('cadeia de suprimentos', () => {
  it('o Yarn não roda script de instalação, e nenhum pacote foi liberado sem motivo', () => {
    expect(read('.yarnrc.yml')).toMatch(/^enableScripts: false$/m);
    const pkg = JSON.parse(read('package.json')) as { dependenciesMeta?: object };
    expect(pkg.dependenciesMeta ?? {}).toEqual({});
  });

  it('o Dependabot olha Yarn e GitHub Actions toda semana, com poucos pedidos abertos', () => {
    const text = read('.github/dependabot.yml');
    for (const ecosystem of ['npm', 'github-actions']) expect(text).toContain(`package-ecosystem: ${ecosystem}`);
    expect(text.match(/interval: weekly/g)).toHaveLength(2);
    const limits = [...text.matchAll(/open-pull-requests-limit: (\d+)/g)].map((m) => Number(m[1]));
    expect(limits).toHaveLength(2);
    for (const limit of limits) expect(limit).toBeLessThanOrEqual(3);
  });

  it('o CODEOWNERS dá ao dono o repositório inteiro e os caminhos de CI e de agentes', () => {
    const lines = read('.github/CODEOWNERS').split('\n').filter((l) => l && !l.startsWith('#'));
    for (const path of ['*', '/.github/', '/AGENTS.md', '/CLAUDE.md', '/.claude/', '/.vscode/', '/.cursor/', '/.mcp.json', '/.devcontainer/']) {
      expect(lines, path).toContain(`${path} @rodrigodias-evofit`);
    }
  });

  it('a auditoria de dependências reprova achado alto no CI e no verificar --full', () => {
    for (const path of ['.github/workflows/mobile.yml', 'scripts/verificar']) {
      const text = read(path);
      expect(text, path).toContain('yarn npm audit --severity high');
      expect(text, path).not.toContain('--severity critical');
    }
  });
});
