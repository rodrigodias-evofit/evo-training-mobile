# Versões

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
