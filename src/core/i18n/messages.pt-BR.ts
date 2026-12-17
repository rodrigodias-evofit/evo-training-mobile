// Todo texto visível do aplicativo mora aqui.
export const messages = {
  app: { name: 'Evo-Training' },
  login: {
    title: 'Entrar',
    email: 'E-mail',
    password: 'Senha',
    submit: 'Entrar',
    submitting: 'Entrando…',
    required: 'Preencha o e-mail e a senha.',
    invalid: 'E-mail ou senha incorretos.',
  },
  tabs: { today: 'Hoje' },
  today: {
    emptyTitle: 'Nenhuma semana publicada.',
    emptyHelp: 'Seu treinador ainda não aprovou a semana.',
  },
  state: {
    loading: 'Carregando…',
    loadingSlow: 'Está demorando. Você pode tentar de novo.',
    retry: 'Tentar de novo',
    error: 'Não foi possível concluir. Tente de novo.',
    offline: 'Você está sem internet.',
    forbidden: 'Você não tem acesso a esta tela.',
    forbiddenHelp: 'Fale com o administrador da equipe.',
    consentNeeded: (what: string) => `Para continuar, ative a autorização: ${what}.`,
    consentGo: 'Ver autorização',
    empty: 'Nada por aqui ainda.',
  },
} as const;
