# Versões

## v0.5.0 | 17/12/2026 | Sprint 4, PDF da semana e treino sem internet

**Entrou**
- Treino sem internet: o aluno abre o dia, salva séries e alerta de dor sem rede, e o aplicativo envia tudo quando a rede volta, sem duplicar.
- Antes de sair da conta, o aplicativo avisa se há registro não enviado. Ao entrar com outra conta, pergunta antes de apagar os registros do aparelho.

**Testes:** 530 testes e 37 no navegador, na verificação completa do GitHub. Também passou o ciclo completo de ponta a ponta (HIST-ET-020), com API, banco, serviço de PDF, web e aplicativo reais.

**Sem teste ou com limite conhecido**
- O aplicativo instalado e o banco cifrado no aparelho (TP-8). O teste usou a versão de navegador.

**Como voltar:** Instale a v0.4.0. Registros ainda não enviados ficam no aparelho.

## v0.4.0 | 17/12/2026 | Sprint 3, semana do aluno, IA, revisão e aprovação

**Entrou**
- Aba Semana: os 7 dias da semana publicada, com o selo "Hoje" no fuso da equipe, mesmo sem internet.
- Aviso quando o treinador republica a semana.

**Testes:** 365 testes e 33 no navegador, na verificação completa do GitHub. Também passou o teste de ponta a ponta com API, banco, web e aplicativo no navegador, todos reais.

**Sem teste ou com limite conhecido**
- O aplicativo instalado: faltam o Xcode e a plataforma Android 37. O teste real usou a versão de navegador.

**Como voltar:** Instale a v0.3.0.

## v0.3.0 | 17/12/2026 | Sprint 2, método, ficha e autorizações

**Entrou**
- As seis autorizações: o aluno lê o texto, ativa, recusa, revoga e escolhe manter ou apagar.
- Minha ficha, minhas marcas e minhas lesões. A nota da lesão não fica guardada no aparelho.
- Chave "Aparecer no quadro da turma", desligada no início.

**Testes:** 301 testes e 25 no navegador, na verificação completa do GitHub. Também passou o teste de ponta a ponta com API, banco, web e aplicativo no navegador, todos reais.

**Sem teste ou com limite conhecido**
- O aplicativo instalado: faltam o Xcode e a plataforma Android 37. O teste real usou a versão de navegador.

**Como voltar:** Instale a v0.2.0.

## v0.2.0 | 17/12/2026 | Sprint 1, acesso e equipes

**Entrou**
- Entrada por convite, login, termos, redefinição de senha e aparelhos conectados.
- O código do convite e a senha não ficam guardados nem vão para o registro.

**Testes:** 215 testes e 18 no navegador, na verificação completa do GitHub. Também passou o teste de ponta a ponta com API, banco, web e aplicativo no navegador, todos reais.

**Sem teste ou com limite conhecido**
- O aplicativo instalado: faltam o Xcode e a plataforma Android 37. O teste real usou a versão de navegador.
- Cofre e cifra do banco em aparelho real.

**Como voltar:** Instale a v0.1.0.

## v0.1.0 | 17/12/2026 | Sprint 0, fundação

**Entrou**
- Tela de login, aba Hoje e seis estados de tela.
- Token no cofre do aparelho. Banco local cifrado, um por usuário.

**Testes:** 43 testes e 3 no navegador. `expo export` termina para Android e para a web. `scripts/verificar` terminou sem erro.

**Sem teste ou com limite conhecido**
- O aplicativo instalado: faltam o Xcode e a plataforma Android 37.
- Cofre, cifra do banco e formatos de data em aparelho real (TP-8).
- O login ainda fala com um servidor de teste.

**Como voltar:** Primeira versão: não há anterior.
