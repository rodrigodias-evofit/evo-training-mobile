import { Linking } from 'react-native';
import { api, apiBaseUrl } from '@/core/api';
import { auth, localStore } from '@/core/auth';
import { useSync } from '@/core/sync/sync-provider';
import { ExportScreen, privacyApi } from '@/features/privacy';

const privacy = privacyApi(api);
// O link assinado abre no navegador do sistema, que baixa o arquivo. O aplicativo não guarda o link.
const openUrl = (url: string) => Linking.openURL(url);

export default function ExportRoute() {
  const sync = useSync();
  return (
    <ExportScreen
      api={privacy} store={localStore} online={sync?.online ?? true} baseUrl={apiBaseUrl} openUrl={openUrl} onConsent={() => void auth.me()}
    />
  );
}
