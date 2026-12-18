import { resolve } from 'node:path';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';

// HIST-ET-026 (aparelho): portão da autorização (c), envio pela rota 88 com purpose=album, abrir com link novo a cada vez,
// comparar duas datas com as medidas e apagar com volta na falha. A estimativa de gordura não aparece.
const API = 'http://127.0.0.1:4316';
const PASSWORD = 'senha-de-teste-10';
const ONE = 'aluno@exemplo.test';

// As outras telas da pilha continuam montadas, marcadas com `inert`.
const shown = (page: Page, locator: Locator) => locator.and(page.locator(':not([inert] *)')).filter({ visible: true });
const button = (page: Page, name: string) => shown(page, page.getByRole('button', { name, exact: true }));
const text = (page: Page, value: string | RegExp) => shown(page, page.getByText(value, typeof value === 'string' ? { exact: true } : undefined));

interface Upload { purpose: string; angle: string | null; takenOn: string | null; width: number; height: number; jpeg: boolean; exif: boolean; gps: boolean }
interface AlbumState { photos: { photoId: string; angle: string; takenOn: string }[]; deletes: number; bodyFatCalls: number }
const mealsState = async (request: APIRequestContext): Promise<{ uploads: Upload[]; linksIssued: number; contentServed: number }> =>
  (await request.get(`${API}/__meals`)).json();
const albumState = async (request: APIRequestContext): Promise<AlbumState> => (await request.get(`${API}/__album?email=${encodeURIComponent(ONE)}`)).json();
const setConsents = async (request: APIRequestContext, data: object) => expect((await request.post(`${API}/__meals`, { data })).status()).toBe(204);
const setAlbum = async (request: APIRequestContext, data: object) =>
  expect((await request.post(`${API}/__album`, { data: { email: ONE, ...data } })).status()).toBe(204);
/** Data em DD/MM/AAAA no fuso da equipe, `delta` dias a partir de hoje. */
const ddmm = (delta: number) =>
  new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(Date.now() + delta * 86_400_000));

test.beforeEach(async ({ page, request }) => {
  await page.route('**/_expo/static/**', (route) => route.fulfill({ path: resolve('dist-web', `.${decodeURIComponent(new URL(route.request().url()).pathname)}`) }));
  await request.post(`${API}/__reset`);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto('/login');
});

async function signIn(page: Page) {
  const pack = page.waitForResponse((response) => response.url().endsWith('/v1/athletes/me/offline-pack') && response.status() === 200);
  await page.getByLabel('E-mail').fill(ONE);
  await page.getByLabel('Senha', { exact: true }).fill(PASSWORD);
  await button(page, 'Entrar').click();
  await pack;
}

async function openAlbum(page: Page) {
  await page.getByRole('tab', { name: 'Evolução' }).click();
  await expect(page).toHaveURL(/\/evolucao$/);
  await button(page, 'Álbum de evolução').click();
  await expect(page).toHaveURL(/\/evolucao\/album$/);
}

async function noHorizontalScrollNorFat(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth), 'sem rolagem horizontal a 360 px').toBeLessThanOrEqual(360);
  expect(await page.evaluate(() => document.body.innerText.toLowerCase())).not.toContain('gordura');
}

/** JPEG de 2400 × 1800 com um bloco EXIF que leva a marca "GPS". O aparelho precisa tirar tudo isso antes do envio. */
async function photoWithExif(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 2400;
    canvas.height = 1800;
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#c08040';
    g.fillRect(0, 0, 2400, 1800);
    return canvas.toDataURL('image/jpeg', 0.9).split(',')[1]!;
  });
  const jpeg = Buffer.from(base64, 'base64');
  const tiff = Buffer.concat([Buffer.from('MM\0*\0\0\0\x08\0\0', 'latin1'), Buffer.from('GPS-local-do-aluno\0', 'latin1')]);
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, (payload.length + 2) >> 8, (payload.length + 2) & 0xff]), payload]);
  return Buffer.concat([jpeg.subarray(0, 2), app1, jpeg.subarray(2)]);
}

test('sem (c): o álbum explica e "Ativar" abre a autorização do álbum; nenhuma foto nem botão de adicionar', async ({ page, request }) => {
  await signIn(page);
  await openAlbum(page);
  await expect(text(page, 'Para guardar fotos de evolução, o aplicativo precisa da sua autorização do álbum.')).toBeVisible();
  await expect(button(page, 'Adicionar foto')).toHaveCount(0);
  await noHorizontalScrollNorFat(page);
  await button(page, 'Ativar').click();
  await expect(page).toHaveURL(/\/perfil\/autorizacoes\/album$/);
  expect((await albumState(request)).photos).toEqual([]);
});

test('com (c): a foto vai reduzida e sem EXIF com purpose=album; cada abertura pede um link novo e a imagem chega', async ({ page, request }) => {
  await setConsents(request, { album: 'granted' });
  await signIn(page);
  await openAlbum(page);
  await expect(text(page, 'Nenhuma foto no álbum.')).toBeVisible();
  await expect(text(page, 'Só você vê estas fotos. Seu treinador só vê se você ativar a autorização do treinador.')).toBeVisible();
  await noHorizontalScrollNorFat(page);

  await button(page, 'Adicionar foto').click();
  await expect(page).toHaveURL(/\/evolucao\/album\/adicionar$/);
  // Um cabeçalho só: o título da tela aparece uma vez e a pilha de fora não mostra o nome da pasta.
  await expect(text(page, 'Adicionar foto')).toHaveCount(1);
  await expect(text(page, 'album')).toHaveCount(0);
  await shown(page, page.getByRole('radio', { name: 'Frente' })).click();
  const photo = await photoWithExif(page);
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Galeria').click();
  await (await chooser).setFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: photo });
  await expect(text(page, 'Foto pronta para enviar.')).toBeVisible();
  await noHorizontalScrollNorFat(page);
  await button(page, 'Enviar foto').click();
  await expect(page).toHaveURL(/\/evolucao\/album$/);

  const [upload] = (await mealsState(request)).uploads;
  expect(upload).toMatchObject({ purpose: 'album', angle: 'front', jpeg: true, exif: false, gps: false, width: 1600, height: 1200 });
  const tile = shown(page, page.getByRole('link', { name: `Abrir a foto de frente de ${ddmm(0)}`, exact: true }));
  await expect(tile).toBeVisible();
  expect((await mealsState(request)).linksIssued).toBe(0); // a lista não abre imagem

  for (const round of [1, 2]) {
    await tile.click();
    await expect(page).toHaveURL(/\/evolucao\/album\/[0-9a-f-]{36}$/);
    // A imagem vem para a memória (data:), não para um endereço que o navegador guardaria.
    const img = shown(page, page.locator(`img[alt="Foto de frente de ${ddmm(0)}"]`));
    await expect(img).toBeVisible();
    expect(await img.getAttribute('src')).toMatch(/^data:image\/jpeg;base64,/);
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
    await expect.poll(async () => (await mealsState(request)).linksIssued).toBe(round);
    await page.goBack();
    await expect(page).toHaveURL(/\/evolucao\/album$/);
  }
  expect((await albumState(request)).bodyFatCalls).toBe(0);
});

test('comparar: só o mesmo ângulo; lado a lado com data e medidas, ou "Sem medidas nesta data."', async ({ page, request }) => {
  await setConsents(request, { album: 'granted', diary: 'granted' });
  await setAlbum(request, { seed: [{ angle: 'front', daysAgo: 14 }, { angle: 'side', daysAgo: 14 }, { angle: 'front', daysAgo: 0 }] });
  const seed = [{ id: '00000000-0000-7000-8000-000000026001', daysAgo: 0, weightKg: 78.1, cm: { waistCm: 81 } }];
  expect((await request.post(`${API}/__measurements`, { data: { email: ONE, seed } })).status()).toBe(204);
  await signIn(page);
  await openAlbum(page);
  await expect(shown(page, page.getByRole('link', { name: `Abrir a foto de lado de ${ddmm(-14)}`, exact: true }))).toBeVisible();
  await button(page, 'Comparar').click();
  await expect(page).toHaveURL(/\/evolucao\/album\/comparar$/);
  const first = shown(page, page.getByRole('radiogroup', { name: 'Primeira foto' }));
  await expect(first.getByRole('radio')).toHaveCount(2); // a foto de lado não tem par
  await first.getByRole('radio', { name: `Frente, ${ddmm(0)}` }).click();
  const second = shown(page, page.getByRole('radiogroup', { name: 'Segunda foto (mesmo ângulo)' }));
  await expect(second.getByRole('radio')).toHaveCount(1);
  await second.getByRole('radio', { name: `Frente, ${ddmm(-14)}` }).click();
  await button(page, 'Comparar').click();
  await expect(text(page, `Foto de ${ddmm(0)}`)).toBeVisible();
  await expect(text(page, `Foto de ${ddmm(-14)}`)).toBeVisible();
  await expect(text(page, 'Peso 78,1 kg')).toBeVisible();
  await expect(text(page, 'Cintura 81,0 cm')).toBeVisible();
  await expect(text(page, 'Sem medidas nesta data.')).toBeVisible();
  for (const day of [ddmm(0), ddmm(-14)]) {
    const img = shown(page, page.locator(`img[alt="Foto de frente de ${day}"]`));
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  }
  await noHorizontalScrollNorFat(page);
});

test('apagar duas fotos: somem na hora, voltam com o erro da rota 95 e saem de vez na segunda tentativa', async ({ page, request }) => {
  await setConsents(request, { album: 'granted' });
  await setAlbum(request, { seed: [{ angle: 'front', daysAgo: 7 }, { angle: 'side', daysAgo: 7 }, { angle: 'back', daysAgo: 1 }], failNextDelete: true });
  await signIn(page);
  await openAlbum(page);
  const front = `de frente de ${ddmm(-7)}`;
  const side = `de lado de ${ddmm(-7)}`;
  await expect(shown(page, page.getByRole('link', { name: `Abrir a foto ${front}`, exact: true }))).toBeVisible();

  for (const outcome of ['falha', 'sucesso'] as const) {
    await button(page, 'Escolher fotos para apagar').click();
    await shown(page, page.getByRole('checkbox', { name: `Selecionar a foto ${front}`, exact: true })).click();
    await shown(page, page.getByRole('checkbox', { name: `Selecionar a foto ${side}`, exact: true })).click();
    await button(page, 'Apagar 2 fotos').click();
    await expect(text(page, 'Apagar 2 fotos? Isso não tem volta.')).toBeVisible();
    await button(page, 'Apagar').click();
    if (outcome === 'falha') {
      await expect(text(page, 'As fotos não foram apagadas. Tente de novo.')).toBeVisible();
      await expect(shown(page, page.getByRole('link', { name: `Abrir a foto ${front}`, exact: true }))).toBeVisible();
      expect((await albumState(request)).photos).toHaveLength(3);
    } else {
      await expect(text(page, 'As fotos serão removidas do armazenamento em até 24 horas.')).toBeVisible();
      await expect(shown(page, page.getByRole('link', { name: `Abrir a foto ${front}`, exact: true }))).toHaveCount(0);
      await expect(shown(page, page.getByRole('link', { name: `Abrir a foto ${side}`, exact: true }))).toHaveCount(0);
      expect((await albumState(request)).photos.map(({ angle }) => angle)).toEqual(['back']);
    }
  }
  await noHorizontalScrollNorFat(page);
});
