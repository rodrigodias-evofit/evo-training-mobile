import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const src = fileURLToPath(new URL('./src', import.meta.url));

// Duas partes: `node` testa tudo o que não é componente; `dom` testa componente, com react-native-web no lugar de react-native.
// As próximas histórias usam esta configuração e não criam outra.
export default defineConfig({
  test: {
    projects: [
      {
        resolve: { alias: { '@': src } },
        test: { name: 'node', environment: 'node', include: ['src/**/*.spec.ts'], exclude: ['src/{components,features}/**'] },
      },
      {
        resolve: { alias: { '@': src, 'react-native': 'react-native-web' } },
        test: {
          name: 'dom',
          environment: 'jsdom',
          // `src/core/**/*.spec.tsx`: teste de provedor React do núcleo (o `SyncProvider`), que precisa do DOM.
          include: ['src/{components,features}/**/*.spec.{ts,tsx}', 'src/core/**/*.spec.tsx'],
          setupFiles: ['src/test/setup.ts'],
        },
      },
    ],
  },
});
