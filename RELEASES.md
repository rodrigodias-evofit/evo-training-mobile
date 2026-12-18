# Versões

## v0.8.0 | 18/12/2026 | Decisões do dono: aviso versão 2

**Entrou**
- O aplicativo confere o aviso de privacidade quando volta para a frente. Quem estava com o aplicativo aberto também vê o aviso novo e aceita de novo.
- Os agentes de código não leem os arquivos de segredo.

**Testes:** 772 testes rápidos passaram.

**Como voltar:** publique de novo a 0.7.1. Nenhuma versão foi para as lojas.

## v0.7.1 | 18/12/2026 | Correções da auditoria de segurança

**Entrou**
- Teto de fotos: o aluno vê "Você chegou ao limite de fotos. Apague uma foto para enviar outra." e não fica tentando de novo. A refeição pode ser salva sem a foto.
- O quadro do WOD funciona sem o id dos colegas.
- As fotos guardadas no aparelho são apagadas ao sair da conta.
- Scripts de instalação desligados, e o Dependabot só propõe correção nos módulos do SDK do Expo.

**Testes:** 770 testes rápidos e a exportação Android passaram.

**Como voltar:** publique de novo a versão 0.7.0. Nenhuma versão foi para as lojas.

## v0.7.0 | 18/12/2026 | Sprint 6, evolução e direitos do titular

**Entrou**
- Peso e medidas com gráfico e diferença, também sem internet.
- Álbum de evolução: fotos reduzidas, sem EXIF e sem GPS, mostradas só na memória (nada vai para a galeria nem para arquivo).
- Privacidade e meus dados: exportar com senha, apagar a conta com senha (o aparelho apaga o banco local, a fila e a sessão), histórico de acessos e aviso de privacidade, também sem internet.
- Com as seis autorizações revogadas, as telas de saúde mostram só o motivo e o atalho; treino e WOD seguem, também sem internet.

**Testes:** 757 testes e 71 no navegador. Também passou o teste real do sprint 6, duas vezes seguidas, com API, banco, serviço de PDF, web e aplicativo reais: medidas com (a) e (f), álbum cifrado e sem EXIF, gordura desligada, exportação com senha, apagamento da conta com o banco e o disco conferidos, histórico de acessos, uso de IA e CSV da auditoria, e registros sem dado pessoal.

**Sem teste ou com limite conhecido**
- O aplicativo instalado, a câmera real e o banco cifrado no aparelho (TP-8). Leitor de tela.
- Se o banco do aparelho recusar a limpeza duas vezes, a sessão sai, mas o arquivo cifrado fica no aparelho.
- Medida apagada em outro aparelho não some deste.

**Como voltar:** Instale a v0.6.0. Registros ainda não enviados ficam no aparelho.

## v0.6.0 | 18/12/2026 | Sprint 5, WOD, refeições e análise por IA

**Entrou**
- WOD do dia, registro de resultado (também sem internet) e quadro da turma só com quem ativou a opção.
- Refeições com foto: a foto é reduzida para 1600 px e perde o EXIF e o GPS antes do envio.
- Análise de refeição por IA: o botão só aparece com a chave de recurso, a autorização e internet. A estimativa só vira valor da refeição depois de "Confirmar".

**Testes:** 630 testes e 47 no navegador. Também passou o teste real do sprint 5, com API, banco, serviço de PDF, web e aplicativo reais: turma e WOD com PDF, resultado e quadro, refeição com foto cifrada e sem EXIF, acesso do treinador com e sem autorização e revogação.

**Sem teste ou com limite conhecido**
- O aplicativo instalado, a câmera real e o banco cifrado no aparelho (TP-8). O teste usou a versão de navegador.
- Na versão de navegador, um toque em "Salvar" logo depois da foto pode ser ignorado (sem perda de dado).

**Como voltar:** Instale a v0.5.0. Registros ainda não enviados ficam no aparelho.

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
