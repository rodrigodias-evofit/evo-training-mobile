import { Redirect } from 'expo-router';

// O aplicativo abre em `/`. O layout das abas manda para o login quando não há token.
export default function Index() {
  return <Redirect href="/hoje" />;
}
