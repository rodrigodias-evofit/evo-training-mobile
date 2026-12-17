/** Busca de vídeo do exercício (L-23). O valor padrão nunca fica vazio. */
export const DEFAULT_VIDEO_SEARCH_BASE_URL = 'https://www.youtube.com/results?search_query=';

/** Só vale base com https. Sem valor, ou com outro valor, vale o padrão. */
const baseOr = (base: string | undefined) => (base && /^https:\/\/\S+$/.test(base) ? base : DEFAULT_VIDEO_SEARCH_BASE_URL);

/**
 * Único lugar que monta o endereço do vídeo: a base mais a consulta que a API mandou, codificada.
 * A consulta nunca leva dado do aluno, e o texto dela nunca muda o servidor do endereço.
 */
export const videoSearchUrl = (videoQuery: string, base = process.env.EXPO_PUBLIC_VIDEO_SEARCH_BASE_URL) =>
  `${baseOr(base)}${encodeURIComponent(videoQuery)}`;
