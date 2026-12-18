# Ginga · modelo 7

O app do aluno usa o modelo 7 do PDF “Modelos Design System - App de Treino” e as regras do arquivo `DESIGN_SYSTEM_GINGA.md`. O Expo compartilha os componentes entre Android, iOS e navegador.

## Hoje

As capturas mostram a mesma sessão com dados de teste. Na segunda imagem, o aluno salvou as quatro séries do primeiro exercício.

| Antes do treino | Após o primeiro exercício |
| --- | --- |
| ![Hoje com três exercícios e o botão Iniciar treino](hoje.png) | ![O primeiro exercício tem um sinal de conclusão. A barra marca 33% e o botão permite continuar o treino.](progresso.png) |

O cartão usa o título do dia e a data da semana publicada. A estimativa de duração vem de `profile.minutesPerSession` na ficha do aluno. Se a ficha não tiver esse valor, o cartão omite a estimativa.

O app conta cada item da prescrição uma vez. Todas as séries previstas precisam estar salvas como feitas. Quando a prescrição omite o número de séries, o formulário oferece uma série. Os círculos mostram o estado dos registros. Para alterá-los, o aluno abre o treino e salva a série.

## Componentes

| Área | Onde alterar |
| --- | --- |
| Cores, raios e tipografia | [Tema](../../src/core/theme/index.ts) |
| Fontes locais Archivo e Inter | [Layout principal](../../app/_layout.tsx) |
| Fundo fixo e cabeçalhos | [ScreenLayout e BackgroundBlobs](../../src/components/background.tsx) |
| Cartões, barra de progresso, etiquetas e marca de conclusão | [Componentes Ginga](../../src/components/ginga.tsx) |
| Formulários e ações | [Campos](../../src/components/fields.tsx) e [botões](../../src/components/button.tsx) |
| Cabeçalhos de página, seções e links de menu | [Page](../../src/components/page.tsx) |
| Seis abas do aluno | [Navegação](../../app/%28tabs%29/_layout.tsx) |
| Séries, carga e vídeo | [Exercise](../../src/features/training/components/exercise.tsx) |

O verde identifica ações e conclusão. O amarelo indica progresso e destaques. O azul identifica cargas e links. O preto dá estrutura aos textos, às bordas e ao cartão do dia. O gráfico usa verde para quedas e azul para aumentos, sempre com o sinal da diferença.

O navegador aplica o desfoque pelo CSS. A versão nativa usa `expo-blur`. No Android anterior à API 31, os cartões mantêm a transparência sem desfoque. Os controles têm pelo menos 44 pontos. A aba ativa também muda o peso e a caixa do texto.
