import { Platform } from 'react-native';

/** Nome que o aluno reconhece na lista de aparelhos. A API aceita até 80 caracteres. */
export function deviceLabel(): string | undefined {
  if (Platform.OS === 'ios') return Platform.constants.interfaceIdiom === 'pad' ? 'iPad' : 'iPhone';
  if (Platform.OS === 'android') return `${Platform.constants.Brand} ${Platform.constants.Model}`.trim().slice(0, 80) || undefined;
  return undefined;
}
