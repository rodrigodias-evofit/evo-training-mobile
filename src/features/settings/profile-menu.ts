import { messages } from '@/core/i18n/messages.pt-BR';

export interface ProfileMenuItem {
  id: string;
  label: string;
  href: string;
}

/** Cada história acrescenta a sua linha no fim. */
export const profileMenuItems: ProfileMenuItem[] = [
  { id: 'aparelhos', label: messages.profile.devices, href: '/perfil/aparelhos' },
  { id: 'consents', label: messages.profile.consents, href: '/perfil/autorizacoes' },
  { id: 'sheet', label: messages.profile.sheet, href: '/perfil/ficha' },
  { id: 'privacy', label: messages.profile.privacy, href: '/perfil/privacidade' }, // HIST-ET-027
];
