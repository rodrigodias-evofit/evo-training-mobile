import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_VIDEO_SEARCH_BASE_URL, videoSearchUrl } from './video-search';

afterEach(() => vi.unstubAllEnvs());

describe('endereço do vídeo', () => {
  it('sem base configurada, usa a busca padrão e codifica a consulta da API', () => {
    expect(videoSearchUrl('agachamento livre execucao', undefined)).toBe('https://www.youtube.com/results?search_query=agachamento%20livre%20execucao');
    expect(videoSearchUrl('x', '')).toBe(`${DEFAULT_VIDEO_SEARCH_BASE_URL}x`);
  });

  it('lê a base da variável pública', () => {
    vi.stubEnv('EXPO_PUBLIC_VIDEO_SEARCH_BASE_URL', 'https://busca.exemplo.test/?q=');
    expect(videoSearchUrl('remada execucao')).toBe('https://busca.exemplo.test/?q=remada%20execucao');
  });

  it('base sem https volta ao padrão', () => {
    for (const bad of ['http://busca.exemplo.test/?q=', 'javascript:alert(1)', '//busca.exemplo.test/', 'https://a b']) {
      expect(videoSearchUrl('x', bad), bad).toBe(`${DEFAULT_VIDEO_SEARCH_BASE_URL}x`);
    }
  });

  it('o texto da consulta não escapa para o endereço', () => {
    const url = new URL(videoSearchUrl('a&b=c#d/../', undefined));
    expect(url.host).toBe('www.youtube.com');
    expect([...url.searchParams]).toEqual([['search_query', 'a&b=c#d/../']]);
    expect(url.hash).toBe('');
  });
});
