// Ginga. O nome de cada fonte corresponde ao peso carregado pelo Expo.
export const theme = {
  background: '#F4F6F1',
  surface: '#FFFFFF',
  glass: 'rgba(255,255,255,0.72)',
  nav: 'rgba(255,255,255,0.78)',
  text: '#10140F',
  hero: 'rgba(16,20,15,0.92)',
  border: 'rgba(16,20,15,0.88)',
  navBorder: 'rgba(16,20,15,0.85)',
  textMuted: '#5C675C',
  mutedDark: '#A8B2A6',
  line: '#DCE2D8',
  disabled: '#ABB5A8',
  accent: '#0E7A46',
  accentDark: '#0A5F36',
  accentFg: '#FFFFFF',
  yellow: '#FFC818',
  shadow: 'rgba(255,200,24,0.9)',
  track: 'rgba(244,246,241,0.22)',
  blue: '#1D4FD7',
  blueDark: '#1639A8',
  tintGreen: '#DFEDE2',
  tintBlue: '#DCE7FB',
  danger: '#C52020',
  borderWidth: 1.5,
  radius: { sm: 10, md: 14, lg: 16, pill: 999 },
  blur: { card: 10, nav: 14 },
  font: {
    body: 'Inter_400Regular', medium: 'Inter_500Medium', semi: 'Inter_600SemiBold',
    bold: 'Inter_700Bold', heavy: 'Inter_800ExtraBold', display: 'Archivo_800ExtraBold',
  },
} as const;

const display = { fontFamily: theme.font.display, textTransform: 'uppercase', letterSpacing: -0.5, color: theme.text } as const;
export const type = {
  screen: { ...display, fontSize: 30 },
  hero: { ...display, fontSize: 24, color: theme.background },
  section: { ...display, fontSize: 15, letterSpacing: 0.8 },
  load: { ...display, fontSize: 22, color: theme.blue },
  primary: { ...display, fontSize: 14, letterSpacing: 0.8, color: theme.accentFg },
  chip: { fontFamily: theme.font.heavy, fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.8 },
  label: { fontFamily: theme.font.semi, fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.8, color: theme.textMuted },
  name: { fontFamily: theme.font.semi, fontSize: 15, color: theme.text },
  body: { fontFamily: theme.font.body, fontSize: 15, lineHeight: 22, color: theme.text },
  detail: { fontFamily: theme.font.body, fontSize: 13, lineHeight: 19, color: theme.textMuted },
  small: { fontFamily: theme.font.body, fontSize: 12, lineHeight: 17, color: theme.textMuted },
} as const;

export const hardShadow = { boxShadow: [{ offsetX: 3, offsetY: 3, blurRadius: 0, color: theme.shadow }] };
export const card = {
  backgroundColor: theme.glass, borderWidth: theme.borderWidth, borderColor: theme.border,
  borderRadius: theme.radius.md, padding: 15, gap: 10,
};
export const TOUCH_TARGET = 44;
