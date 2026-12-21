# Cronômetro de séries e descanso

O treinador edita o exercício no rascunho da semana. Em **Cronômetro**, ele informa o descanso entre séries em segundos, aplica a alteração, salva e publica a semana. O descanso aceita de 1 a 3600 segundos. O app sugere 60 segundos quando o campo está vazio.

A aba **Hoje** mostra a lista completa. Ao tocar em **Iniciar treino**, o aluno começa uma sessão com um relógio de tempo total. A tela mostra uma série por vez. Quando o treinador define a duração de uma série, o aluno pode tocar em **Cronometrar** para iniciar a contagem regressiva.

A tela identifica a série atual e mostra uma barra dividida por série. Depois de terminar a primeira série, o aluno toca em **Iniciar descanso da série 1**. O indicador amarelo mostra **1º intervalo** e o relógio indica **Descanso 1**. O relógio geral continua contando mesmo se o aluno pausar o descanso. Durante o intervalo, ele pode preencher carga, repetições e RPE. Ao fim do intervalo, o app salva a série e abre a próxima. Se algum campo for inválido, o app pede a correção antes de avançar.

O aluno também pode tocar em **Salvar sem descanso** ou encurtar o intervalo com **Encerrar descanso e avançar**. Depois da última série, o app abre o próximo exercício. Em **Revisar séries**, o aluno pode conferir os tempos e corrigir os registros. Em **Finalizar treino**, ele confere o tempo total, as séries concluídas e a soma dos descansos antes de confirmar o encerramento.

O aluno pode usar **Ajustar** para trocar o intervalo desse exercício no treino atual. A alteração preserva os segundos já transcorridos. O botão **Usar tempo do treinador** recupera a prescrição. Os ajustes e os tempos medidos ficam no aparelho até o aluno finalizar o treino.

## Roteiro de teste com o celular bloqueado

Use uma instalação nativa que inclua a nova versão do app e o módulo de notificações. O navegador só permite testar a contagem e o som com a página ativa. O aviso com a tela bloqueada depende das permissões do aparelho.

1. No painel, publique um exercício com duas séries, duração de 20 segundos e descanso de 75 segundos. No celular, abra o treino e confira se o descanso indica **01:15** e **Definido pelo treinador**.
2. Toque em **Cronometrar**. Permita as notificações e, se o Android oferecer a opção, toque em **Permitir alarmes exatos**. Zere a série antes do próximo teste.
3. Inicie a série de novo e bloqueie o celular. Confira se o aviso chega uma única vez ao fim dos 20 segundos. Desbloqueie e verifique se o relógio mostra **00:00**.
4. Toque em **Iniciar descanso da série 1** e bloqueie o celular por cerca de 15 segundos. Ao voltar, deve faltar cerca de um minuto. Pause e bloqueie de novo. Com a pausa explícita, o tempo deve permanecer igual e o aparelho deve cancelar o aviso anterior.
5. Retome o descanso. Ajuste o total para 30 segundos. Confira se o tempo que já passou foi descontado. Saia da tela e abra **Continuar treino**. Verifique o tempo restante e o aviso ao chegar a zero.
6. Restaure o tempo do treinador e inicie outra série. Inicie o descanso e toque em **Encerrar descanso e avançar**. Confira se o aparelho cancelou o aviso e se o resumo contabilizou só o tempo que passou.
7. Repita com o treino já baixado e o aparelho sem internet. Se você negar a permissão de notificações, o app deve exibir uma orientação e manter a contagem.
