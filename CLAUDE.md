# Evo-Training · App do aluno

O projeto usa Expo e React Native. Leia o README e, quando existir, `../RETOMADA.md`. A paleta Ginga, modelo 7, está em `src/core/theme/index.ts`. Concentre o texto de interface em `src/core/i18n/messages.pt-BR.ts`.

## Comportamento esperado

- No convite, o aluno marca os equipamentos disponíveis ou escolhe **Só peso do corpo**. Em **Perfil → Minha ficha → Editar equipamentos**, pode mudar a lista. O cadastro e a ficha compartilham `src/components/equipment-picker.tsx`. A opção vazia é uma escolha explícita. Uma falha de rede deve preservar a edição.
- Abrir um treino para consulta não deve criar uma sessão no painel. O app mantém a sessão local até o primeiro registro do aluno. Preserve a sincronização dos treinos sem conexão.
- O aluno acompanha uma série por vez. O descanso sugerido pelo treinador pode ser ajustado apenas para o exercício no treino atual. Use `docs/cronometro.md` para conferir a retomada, a pausa e os alertas em aparelho físico. O navegador não garante o aviso com tela bloqueada.
- O download da semana consulta o estado do PDF, baixa os bytes e lê o nome do arquivo em `Content-Disposition`. Verifique também pelo navegador com app e API em portas diferentes.

## Verificação

O contrato vem de `evo-training-api`. Use `yarn contract:sync` quando a origem mudar e `yarn contract:check` para conferir. Neste Mac, passe os comandos pesados pela fila `heavy`. Use até dois processos no Vitest e um no Playwright. O servidor de testes simulado pode disputar a porta 4313 com o app local. Confira as portas antes de iniciar.
