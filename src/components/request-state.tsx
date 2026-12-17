import { messages } from '@/core/i18n/messages.pt-BR';
import { Button } from './button';
import { StatePage } from './page';
import { limitedText, type LoadState } from './request';
import { StateConsentNeeded, StateError, StateForbidden, StateLoading, StateOffline } from './states';

interface RequestStateProps {
  state: Exclude<LoadState<unknown>, { status: 'ready' }>;
  offlineHelp: string;
  onRetry: () => void;
  /** Autorização que esta tela pede. O padrão são os termos. */
  consent?: { missing: string; unlocks: string; unchanged: string };
  /** Leva ao lugar em que a pessoa dá o aceite que falta. */
  onConsent: () => void;
}

/** Carregando, erro, sem internet, sem acesso e autorização recusada ou revogada. O vazio é de cada tela. */
export function RequestState({ state, offlineHelp, onRetry, consent = messages.consentTerms, onConsent }: RequestStateProps) {
  if (state.status === 'loading') return <StateLoading slow={state.slow} onRetry={onRetry} />;
  switch (state.refusal.failure) {
    case 'offline':
      return (
        <StatePage footer={<Button label={messages.state.retry} onPress={onRetry} />}>
          <StateOffline keepsWorking={offlineHelp} />
        </StatePage>
      );
    case 'forbidden':
      return <StateForbidden />;
    case 'consent':
      return <StateConsentNeeded {...consent} onGo={onConsent} />;
    case 'limited':
      return <StateError description={limitedText(state.refusal.retryAfterSec)} onRetry={onRetry} />;
    default:
      return <StateError onRetry={onRetry} />;
  }
}
