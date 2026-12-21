# Cronômetro de séries e descanso

O treinador edita o exercício no rascunho da semana. Em **Cronômetro**, ele informa o descanso entre séries em segundos, aplica a alteração, salva e publica a semana. O descanso aceita de 1 a 3600 segundos. O app sugere 60 segundos quando o campo está vazio.

No treino do dia, o aluno toca em **Cronometrar** na série. A contagem é crescente em exercícios livres. Quando o treinador informa a duração da série, o relógio conta até zero. O aluno toca em **Descansar** ou salva a série em andamento como feita para iniciar o intervalo. Ele também pode iniciar o descanso diretamente.

O aluno pode usar **Ajustar** para trocar o intervalo desse exercício no treino atual. A alteração preserva os segundos já transcorridos. O botão **Usar tempo do treinador** recupera a prescrição. Os ajustes e os tempos medidos ficam no aparelho até o aluno finalizar o treino.

## Roteiro de teste com o celular bloqueado

Use uma instalação nativa que inclua a nova versão do app e o módulo de notificações. O navegador só permite testar a contagem e o som com a página ativa. O aviso com a tela bloqueada depende das permissões do aparelho.

1. No painel, publique um exercício com duas séries, duração de 20 segundos e descanso de 75 segundos. No celular, abra o treino e confira se o descanso indica **01:15** e **Definido pelo treinador**.
2. Inicie uma série. Permita as notificações e, se o Android oferecer a opção, toque em **Permitir alarmes exatos**. Zere a série antes do próximo teste.
3. Inicie a série de novo e bloqueie o celular. Confira se o aviso chega uma única vez ao fim dos 20 segundos. Desbloqueie e verifique se o relógio mostra **00:00**.
4. Toque em **Descansar** e bloqueie o celular por cerca de 15 segundos. Ao voltar, deve faltar cerca de um minuto. Pause e bloqueie de novo. Com a pausa explícita, o tempo deve permanecer igual e o aparelho deve cancelar o aviso anterior.
5. Retome o descanso. Ajuste o total para 30 segundos. Confira se o tempo que já passou foi descontado. Saia da tela e abra **Continuar treino**. Verifique o tempo restante e o aviso ao chegar a zero.
6. Restaure o tempo do treinador e inicie outra série. Finalize o treino com um aviso pendente e confira se o aparelho o cancelou.
7. Repita com o treino já baixado e o aparelho sem internet. Se você negar a permissão de notificações, o app deve exibir uma orientação e manter a contagem.
