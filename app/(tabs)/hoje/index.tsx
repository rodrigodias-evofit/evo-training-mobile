import { StateEmpty } from '@/components/states';
import { messages } from '@/core/i18n/messages.pt-BR';

export default function TodayRoute() {
  return <StateEmpty title={messages.today.emptyTitle} description={messages.today.emptyHelp} />;
}
