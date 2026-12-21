# Evo-Training: aplicativo do aluno

Este repositório tem o aplicativo do aluno, feito com Expo 58. O treinador usa a web. O aplicativo fala só com a API.

O [guia visual do Ginga, modelo 7](docs/ginga/README.md) mostra os componentes e o progresso do treino.

O [guia do cronômetro](docs/cronometro.md) explica o intervalo do treinador e o teste com o celular bloqueado.

## Como começar

Você precisa do Node 24.24.0 e do Yarn 4.19.0 (pelo Corepack).

```
yarn install
yarn typecheck
yarn start
```

A variável `EXPO_PUBLIC_API_BASE_URL` define o endereço da API. Sem ela, o aplicativo usa `http://127.0.0.1:4310`. O Expo embute o valor no pacote. Por isso, nenhum segredo entra em variável `EXPO_PUBLIC_*`.

A variável `EXPO_PUBLIC_VIDEO_SEARCH_BASE_URL` define a base da busca de vídeo dos exercícios. Ela só vale com `https`. Sem ela, o aplicativo usa a busca do YouTube. O endereço nunca leva dado do aluno.

O banco cifrado exige um aplicativo compilado com o plugin do `expo-sqlite`. O Expo Go não traz o SQLCipher.

## Como verificar

```
scripts/verificar          # rápido
scripts/verificar --full   # acrescenta exportação web, Playwright, auditoria de pacotes e nomes
```

Não chame `scripts/verificar` com `heavy`: o script já põe cada passo pesado na fila.

O Vitest tem duas partes, em `vitest.config.ts`:

- `node` roda `src/core/**/*.spec.ts`.
- `dom` roda `src/{components,features}/**/*.spec.{ts,tsx}`, com `react-native-web` no lugar de `react-native`. A API de mentira é o `server` de `src/test/setup.ts`.

## Onde ficam as coisas

| Pasta | Conteúdo |
|---|---|
| `app/` | rotas do `expo-router`; cada rota só liga as peças |
| `src/components/` | peças comuns: botão, campos, página, pedido à API e os seis estados de tela |
| `src/features/<área>/` | telas; uma área só importa o `index.ts` de outra |
| `src/core/auth/` | `TokenVault`, o único lugar do token |
| `src/core/db/` | `LocalStore`, o banco local com um arquivo por usuário |
| `src/core/api/` | cliente da API já ligado ao `TokenVault` |
| `src/core/video-search.ts` | único lugar que monta o endereço do vídeo do exercício |
| `src/core/i18n/` | todo texto visível e os formatos de data, hora e número |
| `contract/` | contrato da API; `yarn contract:sync` copia do repositório da API |

## Regras de segurança

- O token fica só no `TokenVault`. No aparelho, ele usa o `expo-secure-store`. O ESLint reprova `AsyncStorage`, `localStorage`, `sessionStorage` e `console` no código do aplicativo.
- A exportação web serve só a teste. Nela, o token fica na memória e some quando a página recarrega.
- O `ExpoSqliteStore` recusa abrir o banco quando o SQLCipher não está no aplicativo.
- Grave dado do aluno dentro de `store.transaction(...)`. O comentário em `src/core/db/local-store.ts` explica o motivo.
