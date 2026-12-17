import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { theme, TOUCH_TARGET } from '@/core/theme';
import { profileMenuItems } from './profile-menu';

/** O menu mora no aplicativo: abre sem internet e não tem estado de carga nem de erro. */
export function ProfileScreen({ onOpen }: { onOpen: (href: string) => void }) {
  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View role="list">
        {profileMenuItems.map(({ id, label, href }) => (
          <View role="listitem" key={id}>
            <Pressable role="link" accessibilityLabel={label} onPress={() => onOpen(href)} style={styles.item}>
              <Text style={styles.label}>{label}</Text>
              <Text aria-hidden style={styles.arrow}>›</Text>
            </Pressable>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, width: '100%', maxWidth: 640, alignSelf: 'center', padding: 24, backgroundColor: theme.background },
  item: {
    minHeight: TOUCH_TARGET, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    paddingVertical: 12, borderBottomWidth: 1, borderColor: theme.border,
  },
  label: { fontSize: 16, color: theme.text },
  arrow: { fontSize: 20, color: theme.textMuted },
});
