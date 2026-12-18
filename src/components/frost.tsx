import type { ViewStyle } from 'react-native';

// O navegador aplica o filtro no próprio cartão para não borrar suas bordas.
export function frostStyle(radius: number): ViewStyle {
  const filter = `blur(${radius}px)`;
  return { backdropFilter: filter, WebkitBackdropFilter: filter } as ViewStyle;
}

export function Frost(_props: { radius: number; color: string }) {
  return null;
}
