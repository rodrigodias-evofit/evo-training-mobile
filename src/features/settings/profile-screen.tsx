import { messages } from '@/core/i18n/messages.pt-BR';
import { View } from 'react-native';
import { LinkRow, Page } from '@/components/page';
import { profileMenuItems } from './profile-menu';

/** O menu mora no aplicativo: abre sem internet e não tem estado de carga nem de erro. */
export function ProfileScreen({ onOpen }: { onOpen: (href: string) => void }) {
  return (
    <Page title={messages.profile.title}>
      <View role="list">
        {profileMenuItems.map(({ id, label, href }) => (
          <View role="listitem" key={id}>
            <LinkRow label={label} onPress={() => onOpen(href)} />
          </View>
        ))}
      </View>
    </Page>
  );
}
