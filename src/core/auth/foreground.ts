/** O pedaço do `AppState` do React Native que este arquivo usa. O teste passa um falso. */
export interface ForegroundSource {
  addEventListener(type: 'change', listener: (status: string) => void): { remove(): void } | undefined;
}

/**
 * Lê /v1/me de novo cada vez que o aplicativo volta para a frente. Sem isso, um aviso novo (por exemplo, o aviso de privacidade
 * versão 2) só aparecia quando a pessoa fechava e abria o aplicativo. Com `termsPending` cheio, o `SessionGate` leva à tela de termos.
 * `me` não muda o estado quando a API não responde: sem internet, a pessoa continua onde está. Devolve a função que para de ouvir.
 */
export function refreshMeOnForeground(source: ForegroundSource, me: () => Promise<unknown>): () => void {
  const sub = source.addEventListener('change', (status) => {
    if (status === 'active') void me().catch(() => undefined);
  });
  return () => sub?.remove();
}
