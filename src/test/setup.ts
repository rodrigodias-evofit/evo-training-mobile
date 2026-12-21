import { cleanup } from '@testing-library/react';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll, vi } from 'vitest';

// O Vitest não passa pelo Metro para resolver os SVGs nativos dos ícones decorativos.
// A versão web com os ícones reais é exercitada no Playwright.
vi.mock('lucide-react-native', () => ({ Timer: () => null, Pause: () => null, Play: () => null, RotateCcw: () => null, Dumbbell: () => null, ChevronRight: () => null }));

/** API de mentira da parte `dom`. Cada teste acrescenta as rotas com `server.use(...)`. */
export const server = setupServer();

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());
