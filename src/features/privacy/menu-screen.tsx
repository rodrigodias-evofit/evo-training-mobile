import { View } from 'react-native';
import { LinkRow, Page } from '@/components/page';
import { messages } from '@/core/i18n/messages.pt-BR';

const t = messages.privacy.menu;

/** As telas de `perfil/privacidade`. "Autorizações" leva à tela da HIST-ET-010. */
export const privacyMenuItems = [
  { id: 'me', label: t.me, href: '/perfil/privacidade/meus-dados' },
  { id: 'export', label: t.export, href: '/perfil/privacidade/exportar' },
  { id: 'access', label: t.access, href: '/perfil/privacidade/acessos' },
  { id: 'erase', label: t.erase, href: '/perfil/privacidade/apagar-conta' },
  { id: 'notice', label: t.notice, href: '/perfil/privacidade/aviso' },
  { id: 'consents', label: t.consents, href: '/perfil/autorizacoes' },
] as const;

/** O menu mora no aplicativo: abre sem internet e não tem estado de carga nem de erro. */
export function PrivacyMenuScreen({ onOpen }: { onOpen: (href: string) => void }) {
  return (
    <Page>
      <View role="list">
        {privacyMenuItems.map(({ id, label, href }) => (
          <View role="listitem" key={id}>
            <LinkRow label={label} onPress={() => onOpen(href)} />
          </View>
        ))}
      </View>
    </Page>
  );
}
