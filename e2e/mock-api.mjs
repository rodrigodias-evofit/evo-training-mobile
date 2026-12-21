// API de mentira para o teste de ponta a ponta. CORS aberto: use só em teste.
// `e2e/contract.spec.ts` confere cada resposta com `contract/openapi.json`.
import { Buffer } from 'node:buffer'; // HIST-ET-023: corpo cru da rota 88
import { randomBytes, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { emptyWeek, weekScenario } from './mock-week.mjs';
import { extendTraining, handleTraining, registerEntity, registerPackSection, setPackConsent as setTrainingConsent } from './mock-training.mjs';
import { applyWodResult, handleWod, wodPackSection } from './mock-wod.mjs';
import { handleMeasurements, measurementEntity } from './mock-measurements.mjs'; // HIST-ET-025
import { handleAlbum } from './mock-album.mjs'; // HIST-ET-026: rotas 93 a 96
import { handleMeals, mealFeatures, mealsExtension, setPackConsent as setMealsConsent } from './mock-meals.mjs'; // HIST-ET-023 e HIST-ET-024

// WOD do aluno (HIST-ET-022): a seção do pacote e a entidade do lote entram pelos registros do treino.
registerPackSection(wodPackSection);
registerEntity('wod_result', (op) => applyWodResult(op));

// Medidas (HIST-ET-025): a entidade entra pelo registro do treino (L-124). O estado de `health_diary` é o que
// `mealsExtension` põe no pacote; a leitura passa pela mesma função, para haver um só dono dessa autorização.
const diary = () => {
  const probe = { consents: {} };
  mealsExtension.pack(probe);
  return probe.consents.health_diary;
};
registerEntity('measurement', measurementEntity(diary));

const PORT = 4316;
const PASSWORD = 'senha-de-teste-10';
const TENANT = '00000000-0000-7000-8000-000000000100';
const PUBLISHED = '2026-12-17T12:00:00.000Z';
const TEAM = { name: 'Equipe Exemplo', accentHex: null };
const TERMS = [
  { docKind: 'terms', version: 1, bodyPt: 'Termos de uso de teste, versão 1.', publishedAt: PUBLISHED },
  { docKind: 'privacy', version: 1, bodyPt: 'Aviso de privacidade de teste, versão 1.', publishedAt: PUBLISHED },
];

const KINDS = ['health', 'health_diary', 'meal_ai', 'album', 'album_coach', 'bodyfat'];
const ERASABLE = ['health', 'health_diary', 'album'];
const REGIONS = ['neck', 'shoulder', 'elbow_wrist', 'upper_back', 'lower_back', 'hip', 'knee', 'ankle_foot', 'other'];
const item = (code, namePt) => ({ code, namePt });
const META = {
  methodVersion: 'teste',
  equipment: [item('barbell', 'Barra'), item('dumbbell', 'Halter')],
  patterns: [item('squat', 'Agachar'), item('overhead_press', 'Empurrar acima da cabeça')],
  formats: [{ code: 'strength', labelPt: 'Força', params: [{ name: 'sets', min: 1, max: 10 }] }],
  conversions: {
    lbToKg: [{ lb: 45, kg: 20 }], runEquivalents: [{ runM: 400, bikeCal: [20, 25], rowM: 500, doubleUnders: 100 }],
    rpePct: [{ pct: 80, rpe: [7, 8] }], duToSu: 2,
  },
  intents: [{ code: 'strength', labelPt: 'Força' }],
};
const exercise = (n, slug, namePt, kind = 'strength', archived = false) => ({
  id: `00000000-0000-7000-8000-0000000002${String(n).padStart(2, '0')}`, slug, namePt, patternCode: 'squat', kind, isTechnique: false, highImpact: false,
  stressRegions: ['knee'], videoQuery: namePt, equipment: ['barbell'], scope: 'base', archived,
});
const EXERCISES = [
  exercise(1, 'agachamento', 'Agachamento'), exercise(2, 'supino', 'Supino'), exercise(3, 'corrida', 'Corrida', 'cardio'),
  exercise(4, 'antigo', 'Exercício antigo', 'strength', true),
];

/** Códigos fixos para o teste. O de redefinição só vale depois do pedido. */
const code = (name) => `${TENANT}.${name.padEnd(43, '0')}`;
const RESET_CODE = code('redefinicao');

const person = (n, name, email, role, accepted) => ({
  user: { id: `00000000-0000-7000-8000-00000000000${n}`, name, email, roles: { admin: false, coach: false, athlete: false, [role]: true } },
  password: PASSWORD,
  accepted: new Map(accepted ? TERMS.map(({ docKind }) => [docKind, PUBLISHED]) : []),
  consents: new Map(), // tipo -> { state, decidedAt, textVersion }
  showOnBoard: false,
  equipment: ['barbell', 'dumbbell'],
  marks: [],
  injuries: [],
});

let people;
let healthVersion; // versão vigente do texto de `health`
let invites; // código -> { email, role, used }
let resetEmail; // dono do código de redefinição; nulo quando ele não vale
let weeks; // e-mail -> resposta da semana do aluno
let sessions; // { id, token, email, client, deviceLabel, lastUsedAt, revoked }
let privacy; // HIST-ET-027: cópias, histórico de acesso, senhas erradas, links e contas apagadas
function reset() {
  people = new Map([
    person(1, 'Aluno Exemplo', 'aluno@exemplo.test', 'athlete', true),
    person(2, 'Aluno Novo', 'novo@exemplo.test', 'athlete', false),
    person(3, 'Treinador Exemplo', 'treinador@exemplo.test', 'coach', true),
  ].map((p) => [p.user.email, p]));
  invites = new Map([
    [code('convite-aluno'), { email: 'convidado@exemplo.test', role: 'athlete', used: false }],
    [code('convite-treinador'), { email: 'outro.treinador@exemplo.test', role: 'coach', used: false }],
    [code('convite-email-em-uso'), { email: 'aluno@exemplo.test', role: 'athlete', used: false }],
    [code('convite-usado'), { email: 'antigo@exemplo.test', role: 'athlete', used: true }],
  ]);
  resetEmail = null;
  healthVersion = 1;
  weeks = new Map();
  sessions = [];
  privacy = { exports: new Map(), access: new Map(), wrong: new Map(), keys: new Map(), links: new Map(), downloads: 0, erased: [] };
}
reset();

function openSession(email, { client, deviceLabel }) {
  const token = `${TENANT}.${randomBytes(32).toString('base64url')}`;
  sessions.push({ id: randomUUID(), token, email, client, deviceLabel: deviceLabel ?? null, lastUsedAt: new Date().toISOString(), revoked: false });
  return { token, user: people.get(email).user, team: TEAM };
}

/** Hoje em Brasília, em AAAA-MM-DD. */
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
/** Hoje em Brasília, 18 anos antes. */
const latestAdultBirthDate = () => `${Number(today().slice(0, 4)) - 18}${today().slice(4)}`;

const versionOf = (kind) => (kind === 'health' ? healthVersion : 1);
function consentOf({ consents }, kind) {
  const { state, decidedAt, textVersion } = consents.get(kind) ?? { state: 'never', decidedAt: null, textVersion: null };
  return { kind, state, decidedAt, textVersion, currentTextVersion: versionOf(kind), stale: state === 'granted' && textVersion < versionOf(kind) };
}
// HIST-ET-028: este arquivo é o dono das rotas 38 e 39. Cada decisão chega ao pacote (rota 63) pelos donos do pacote:
// `health` e `bodyfat` em `mock-training.mjs`, as outras quatro em `mock-meals.mjs`. Assim a tela de autorizações e o pacote
// dizem a mesma coisa, como na API.
const mirrorToPack = (kind, decision) => setTrainingConsent(kind, decision) || setMealsConsent(kind, decision);
const allows = (owner, kind) => consentOf(owner, kind).state === 'granted' && !consentOf(owner, kind).stale;
const isDate = (text) => /^\d{4}-\d\d-\d\d$/.test(text) && !Number.isNaN(Date.parse(text));
const isUuid = (text) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(text);

async function readJson(req) {
  let text = '';
  for await (const chunk of req) text += chunk;
  try {
    const body = JSON.parse(text);
    return body && typeof body === 'object' ? body : null;
  } catch {
    return null;
  }
}

// HIST-ET-023: corpo cru (multipart da rota 88) e refeições no pacote e na rota 64.
async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}
extendTraining(mealsExtension);


// Direitos do titular (HIST-ET-027): rotas 8 e 97 a 103. Este arquivo é o único dono delas.
// A senha e o link nunca vão para o console.
const NOTICE = {
  version: '2027-01', updatedAt: '2027-01-01',
  contact: { name: 'Contato de Privacidade', email: 'privacidade@exemplo.test' },
  sections: [
    { title: 'Quais dados guardamos', body: 'Treinos, refeições, medidas e fotos que você registra. Texto de teste.' },
    { title: 'Seus direitos', body: 'Você pode baixar uma cópia dos seus dados e apagar a sua conta. Texto de teste.' },
  ],
  consents: [
    ['health', 'Dados de saúde'], ['health_diary', 'Diário de saúde'], ['meal_ai', 'Análise de refeição por IA'],
    ['album', 'Álbum de evolução'], ['album_coach', 'Álbum para o treinador'], ['bodyfat', 'Estimativa de gordura'],
  ].map(([kind, label]) => ({ kind, label, description: `Texto de teste de ${kind}.` })),
};
const PASSWORD_WINDOW_MS = 15 * 60_000;
const EXPORTS_PER_DAY = 3;
const LINK_SECONDS = 300;
// ZIP vazio (só o fim do diretório central): o navegador recebe um arquivo válido.
const EMPTY_ZIP = Buffer.from([0x50, 0x4b, 0x05, 0x06, ...new Array(18).fill(0)]);
// 10/01/2027 às 14:32 em Brasília. Cada acesso seguinte é 1 hora mais antigo.
const ACCESS_FROM = Date.parse('2027-01-10T17:32:00.000Z');
const ACCESS_SCOPES = [['health', 'access.health_read'], ['photo', 'access.photo_view'], ['album', 'access.photo_view']];

/** Senha conferida com o limite comum das rotas 8, 99 e 101: a 5ª errada em 15 minutos e as seguintes respondem 429. */
function passwordCheck(owner, given) {
  const now = Date.now();
  const recent = (privacy.wrong.get(owner.user.id) ?? []).filter((at) => now - at < PASSWORD_WINDOW_MS);
  privacy.wrong.set(owner.user.id, recent);
  if (recent.length >= 5) return 'limited';
  if (given === owner.password) return 'ok';
  recent.push(now);
  return recent.length >= 5 ? 'limited' : 'wrong';
}
const exportsOf = (owner) => privacy.exports.get(owner.user.id) ?? [];
const exportDto = ({ id, status, createdAt, expiresAt, bytes, failureCode }) => ({ id, status, createdAt, expiresAt, bytes, failureCode });
const accessEvent = (n) => {
  const [scope, action] = ACCESS_SCOPES[n % ACCESS_SCOPES.length];
  return {
    id: `00000000-0000-7000-8000-000002700${String(n).padStart(3, '0')}`, at: new Date(ACCESS_FROM - n * 3_600_000).toISOString(),
    actorName: n % 4 === 3 ? 'Administrador Exemplo' : 'Treinador Exemplo', actorRole: n % 4 === 3 ? 'admin' : 'coach', action, scope,
  };
};

createServer(async (req, res) => {
  const send = (status, body, headers = {}) => {
    res.writeHead(status, {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization, content-type, x-evo-client, idempotency-key',
      'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      ...headers,
    });
    res.end(body === undefined ? undefined : JSON.stringify(body));
  };
  const fail = (status, code, message, retryAfterSec = null, details = []) =>
    send(status, { error: { code, message, details, requestId: randomUUID(), retryAfterSec } }, retryAfterSec === null ? {} : { 'retry-after': String(retryAfterSec) });

  const route = `${req.method} ${req.url}`;
  const findSession = (r) => sessions.find(({ token }) => r.headers.authorization === `Bearer ${token}`) ?? null;
  if (await handleWod(req, res, { readJson, sessionOf: findSession })) return;
  if (await handleMeals(req, res, { readJson, readBody, sessionOf: findSession })) return; // HIST-ET-023
  if (await handleAlbum(req, res, { readJson, sessionOf: findSession })) return; // HIST-ET-026
  if (await handleMeasurements(req, res, { readJson, sessionOf: findSession, diary })) return; // HIST-ET-025
  if (await handleTraining(req, res, { readJson, sessionOf: findSession, setWeek: (email, week) => weeks.set(email, week) })) return;
  if (req.method === 'OPTIONS') return send(204);
  if (route === 'GET /healthz') return send(200, { ok: true });
  if (route === 'POST /__reset') {
    reset();
    return send(204);
  }

  // Publica a versão 2 do texto de `health`, como a equipe faria com o aplicativo aberto.
  if (route === 'POST /__new-health-text') {
    healthVersion = 2;
    return send(204);
  }

  // Semana do aluno (HIST-ET-015): o teste escolhe o cenário de cada aluno, como se o treinador publicasse.
  if (route === 'POST /__week') {
    const { email, scenario } = (await readJson(req)) ?? {};
    const week = people.has(email) ? weekScenario(scenario) : null;
    if (!week) return fail(400, 'VALIDATION_FAILED', 'Cenário desconhecido.');
    weeks.set(email, week);
    return send(204);
  }

  // HIST-ET-027: o teste escolhe as cópias e o histórico de acesso de cada aluno, como se o servidor os tivesse feito.
  if (route === 'POST /__privacy') {
    const { email, exports, ready, access } = (await readJson(req)) ?? {};
    const found = people.get(email);
    if (!found) return fail(400, 'VALIDATION_FAILED', 'Aluno desconhecido.');
    const now = Date.now();
    if (Array.isArray(exports)) {
      privacy.exports.set(found.user.id, exports.map(({ status, failureCode = null, bytes = null }, i) => ({
        id: `00000000-0000-7000-8000-00000270${String(i + 1).padStart(4, '0')}`, status, failureCode, bytes: status === 'ready' ? (bytes ?? 2_500_000) : bytes,
        createdAt: new Date(now - (i + 1) * 3_600_000).toISOString(), expiresAt: status === 'ready' ? new Date(now + 47 * 3_600_000).toISOString() : null,
      })));
    }
    if (ready) {
      for (const item of exportsOf(found)) {
        if (item.status === 'queued' || item.status === 'running') Object.assign(item, { status: 'ready', bytes: 2_500_000, expiresAt: new Date(now + 48 * 3_600_000).toISOString() });
      }
    }
    if (Number.isInteger(access)) privacy.access.set(found.user.id, Array.from({ length: access }, (_, n) => accessEvent(n)));
    return send(204);
  }
  // HIST-ET-028: o teste concede as seis autorizações de uma vez, como o teste da API faz por SQL (a rota 39 recusa
  // conceder `bodyfat`). O pacote acompanha. `GET` devolve o estado que a rota 38 mostraria.
  if (req.url.startsWith('/__consents')) {
    const email = req.method === 'GET' ? new URL(req.url, 'http://mock').searchParams.get('email') : ((await readJson(req)) ?? {}).email;
    const found = people.get(email);
    if (!found) return fail(400, 'VALIDATION_FAILED', 'Aluno desconhecido.');
    if (req.method === 'GET') return send(200, { consents: KINDS.map((kind) => consentOf(found, kind)) });
    for (const kind of KINDS) {
      found.consents.set(kind, { state: 'granted', decidedAt: new Date().toISOString(), textVersion: versionOf(kind) });
      mirrorToPack(kind, 'granted');
    }
    return send(204);
  }
  if (route === 'GET /__privacy') return send(200, { downloads: privacy.downloads, erased: privacy.erased, people: [...people.keys()] });

  // Rota 103: pública.
  if (route === 'GET /v1/privacy/notice') return send(200, NOTICE, { 'cache-control': 'public, max-age=300' });
  // Rota 100: pública, só com o link assinado da rota 99, preso ao usuário e válido por 300 segundos.
  const download = /^\/v1\/me\/exports\/([^/?]+)\/download(?:\?(.*))?$/.exec(req.url);
  if (download && req.method === 'GET') {
    const query = new URLSearchParams(download[2] ?? '');
    const link = privacy.links.get(query.get('sig') ?? '');
    if (!link || link.exportId !== download[1] || link.u !== query.get('u') || String(link.exp) !== query.get('exp')) return fail(404, 'NOT_FOUND', 'Não encontrado.');
    if (link.exp < Math.floor(Date.now() / 1000)) return fail(410, 'LINK_EXPIRED', 'O link venceu. Peça outro.');
    privacy.downloads += 1;
    res.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': 'attachment; filename="meus-dados.zip"', 'access-control-allow-origin': '*', 'cache-control': 'no-store' });
    return res.end(EMPTY_ZIP);
  }

  if (route === 'POST /v1/auth/login') {
    const body = await readJson(req);
    if (!body || !body.email || !body.password || !['web', 'mobile'].includes(body.client)) return fail(400, 'VALIDATION_FAILED', 'Conteúdo inválido.');
    if (body.email === 'travado@exemplo.test') return fail(401, 'AUTH_INVALID_CREDENTIALS', 'E-mail ou senha incorretos.', 900);
    const found = people.get(body.email);
    if (!found || body.password !== found.password) return fail(401, 'AUTH_INVALID_CREDENTIALS', 'E-mail ou senha incorretos.');
    return send(200, openSession(body.email, body));
  }

  if (route === 'POST /v1/auth/password-reset/request') {
    const body = await readJson(req);
    if (!body?.email) return fail(400, 'VALIDATION_FAILED', 'Conteúdo inválido.');
    if (people.has(body.email)) resetEmail = body.email;
    return send(202);
  }
  if (route === 'POST /v1/auth/password-reset/confirm') {
    const body = await readJson(req);
    if (!body?.token || typeof body.newPassword !== 'string' || body.newPassword.length > 128) return fail(400, 'VALIDATION_FAILED', 'Conteúdo inválido.');
    if (!resetEmail || body.token !== RESET_CODE) return fail(410, 'TOKEN_INVALID', 'Este link não vale mais. Peça um novo.');
    if (body.newPassword.length < 10) return fail(422, 'PASSWORD_WEAK', 'A senha precisa ter de 10 a 128 caracteres.');
    people.get(resetEmail).password = body.newPassword;
    for (const open of sessions) open.revoked ||= open.email === resetEmail;
    resetEmail = null;
    return send(204);
  }
  if (route === 'POST /v1/auth/invites/inspect') {
    const body = await readJson(req);
    if (!body?.token) return fail(400, 'VALIDATION_FAILED', 'Conteúdo inválido.');
    const invite = invites.get(body.token);
    if (!invite || invite.used) return fail(410, 'TOKEN_INVALID', 'Este link não vale mais. Peça um novo.');
    return send(200, {
      teamName: TEAM.name,
      roles: { admin: false, coach: false, athlete: false, [invite.role]: true },
      ...(invite.role === 'athlete' ? { equipmentOptions: META.equipment } : {}),
      emailMasked: invite.email.replace(/^(.).*@/, '$1***@'),
      documents: TERMS.map(({ docKind, version, bodyPt }) => ({ docKind, version, bodyPt })),
    });
  }
  if (route === 'POST /v1/auth/invites/accept') {
    const body = await readJson(req);
    if (!body?.token || !body.name || typeof body.password !== 'string' || !Array.isArray(body.acceptedDocs) || !['web', 'mobile'].includes(body.client)) {
      return fail(400, 'VALIDATION_FAILED', 'Conteúdo inválido.');
    }
    const invite = invites.get(body.token);
    if (!invite || invite.used) return fail(410, 'TOKEN_INVALID', 'Este link não vale mais. Peça um novo.');
    const docs = TERMS.every((term) => body.acceptedDocs.some(({ docKind, version }) => docKind === term.docKind && version === term.version));
    if (!docs || (invite.role === 'athlete' && !body.birthDate)) return fail(422, 'VALIDATION_FAILED', 'Alguns dados estão inválidos. Confira os campos.');
    if (invite.role === 'athlete' && body.birthDate > latestAdultBirthDate()) return fail(422, 'AGE_UNDER_18', 'Esta versão atende só maiores de 18 anos.');
    if (body.password.length < 10) return fail(422, 'PASSWORD_WEAK', 'A senha precisa ter de 10 a 128 caracteres.');
    if (people.has(invite.email)) return fail(409, 'EMAIL_IN_USE', 'Não foi possível usar este e-mail.');
    invite.used = true;
    people.set(invite.email, { ...person(people.size + 1, body.name, invite.email, invite.role, true), equipment: body.equipment ?? [], password: body.password });
    return send(201, openSession(invite.email, body));
  }

  if (!req.url.startsWith('/v1/')) return fail(404, 'NOT_FOUND', 'Rota não encontrada.');
  const session = sessions.find(({ token }) => req.headers.authorization === `Bearer ${token}`);
  if (!session) return fail(401, 'AUTH_REQUIRED', 'Entre de novo.');
  if (session.revoked) return fail(401, 'AUTH_SESSION_REVOKED', 'Sua sessão terminou.');
  session.lastUsedAt = new Date().toISOString();
  const owner = people.get(session.email);
  const { user, accepted } = owner;
  const own = () => sessions.filter(({ email, revoked }) => email === session.email && !revoked);

  if (route === 'POST /v1/auth/logout') {
    session.revoked = true;
    return send(204);
  }
  if (route === 'GET /v1/me') {
    const termsPending = TERMS.filter(({ docKind }) => !accepted.has(docKind)).map(({ docKind, version }) => ({ docKind, version }));
    return send(200, { user, roles: user.roles, team: TEAM, termsPending });
  }
  if (route === 'GET /v1/me/sessions') {
    return send(200, own().map(({ id, client, deviceLabel, lastUsedAt }) => ({ id, client, deviceLabel, lastUsedAt, current: id === session.id })));
  }
  if (route === 'DELETE /v1/me/sessions') {
    for (const other of own()) other.revoked = other !== session;
    return send(204);
  }
  if (req.method === 'DELETE' && req.url.startsWith('/v1/me/sessions/')) {
    const target = own().find(({ id }) => req.url === `/v1/me/sessions/${id}`);
    if (!target) return fail(404, 'NOT_FOUND', 'Sessão não encontrada.');
    target.revoked = true;
    return send(204);
  }
  if (route === 'GET /v1/me/terms') {
    return send(200, { documents: TERMS.map((term) => ({ ...term, accepted: accepted.has(term.docKind), acceptedAt: accepted.get(term.docKind) ?? null })) });
  }
  if (route === 'POST /v1/me/terms-acceptances') {
    const body = await readJson(req);
    if (!body) return fail(400, 'VALIDATION_FAILED', 'Conteúdo inválido.');
    if (!TERMS.some(({ docKind, version }) => docKind === body.docKind && version === body.version)) return fail(422, 'VALIDATION_FAILED', 'Esta versão não é a vigente.');
    if (!accepted.has(body.docKind)) accepted.set(body.docKind, new Date().toISOString());
    return send(204);
  }

  const invalid = (status = 400) => fail(status, 'VALIDATION_FAILED', 'Alguns dados estão inválidos. Confira os campos.');
  if (route === 'GET /v1/consents/texts') {
    return send(200, {
      texts: KINDS.map((kind) => ({ kind, version: versionOf(kind), bodyPt: `Texto de teste de ${kind}, versão ${versionOf(kind)}.`, publishedAt: PUBLISHED })),
    });
  }
  // A chave `realPhotoAi` mora em `mock-meals.mjs` (HIST-ET-024), que a liga pelo `POST /__meals`. Nasce desligada.
  if (route === 'GET /v1/features') return send(200, { realPhotoAi: mealFeatures().realPhotoAi, bodyFatEstimate: false });
  if (route === 'GET /v1/catalog/meta') return send(200, META);
  if (req.method === 'GET' && req.url.startsWith('/v1/catalog/exercises?')) {
    const query = new URL(req.url, 'http://mock').searchParams;
    const q = (query.get('q') ?? '').toLowerCase();
    const items = EXERCISES.filter(({ kind, namePt, archived }) => !archived && (query.get('kind') ?? kind) === kind && namePt.toLowerCase().includes(q));
    return send(200, { items, nextCursor: null });
  }

  // Rota 8: o próprio usuário corrige nome, e-mail e data de nascimento. E-mail e data pedem a senha.
  if (route === 'PATCH /v1/me') {
    const body = await readJson(req);
    const allowed = ['name', 'email', 'birthDate', 'currentPassword'];
    if (!body || Object.keys(body).some((key) => !allowed.includes(key)) || !['name', 'email', 'birthDate'].some((key) => key in body)) return invalid();
    const { name, email, birthDate, currentPassword } = body;
    if (name !== undefined && (typeof name !== 'string' || !name.trim() || name.length > 120)) return invalid();
    if (email !== undefined && (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254)) return invalid();
    if (birthDate !== undefined && (typeof birthDate !== 'string' || !isDate(birthDate))) return invalid();
    if (birthDate !== undefined && !user.roles.athlete) return invalid(422);
    const newEmail = email !== undefined && email.toLowerCase() !== user.email.toLowerCase() ? email : null;
    if (newEmail !== null || birthDate !== undefined) {
      const check = typeof currentPassword === 'string' ? passwordCheck(owner, currentPassword) : 'wrong';
      if (check === 'limited') return fail(429, 'RATE_LIMITED', 'Muitas tentativas. Tente de novo mais tarde.', 900);
      if (check === 'wrong') return fail(422, 'PASSWORD_INVALID', 'Senha incorreta.');
    }
    if (newEmail !== null && [...people.keys()].some((other) => other.toLowerCase() === newEmail.toLowerCase())) return fail(409, 'EMAIL_IN_USE', 'Não foi possível usar este e-mail.');
    if (birthDate !== undefined && birthDate > latestAdultBirthDate()) return fail(422, 'AGE_UNDER_18', 'Esta versão atende só maiores de 18 anos.');
    if (name !== undefined) user.name = name.trim();
    if (birthDate !== undefined) owner.birthDate = birthDate;
    if (newEmail !== null) {
      people.delete(user.email);
      for (const open of sessions.filter(({ email: owned }) => owned === user.email)) {
        open.email = newEmail;
        open.revoked ||= open !== session; // as outras sessões deixam de valer
      }
      user.email = newEmail;
      people.set(newEmail, owner);
    }
    const termsPending = TERMS.filter(({ docKind }) => !accepted.has(docKind)).map(({ docKind, version }) => ({ docKind, version }));
    return send(200, { user, roles: user.roles, team: TEAM, termsPending });
  }

  // Rotas 97 a 102: só o aluno, sobre os próprios dados.
  const privacyPath = /^\/v1\/me\/(exports|deletion|access-history)(?:\/([^/?]+)\/link)?(?:\?(.*))?$/.exec(req.url);
  if (privacyPath) {
    if (!user.roles.athlete) return fail(403, 'FORBIDDEN', 'Você não tem acesso.');
    const [, area, exportId, query = ''] = privacyPath;
    const idempotent = async (run) => {
      const key = req.headers['idempotency-key'];
      if (typeof key !== 'string' || !isUuid(key)) return invalid();
      if (privacy.keys.has(key)) return send(202, privacy.keys.get(key));
      return run((answer) => {
        privacy.keys.set(key, answer);
        return send(202, answer);
      });
    };
    if (area === 'exports' && !exportId && req.method === 'GET' && !query) {
      const items = exportsOf(owner).toSorted((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 10);
      return send(200, { items: items.map(exportDto) });
    }
    if (area === 'exports' && !exportId && req.method === 'POST' && !query) {
      const body = await readJson(req);
      if (body !== null && Object.keys(body).length > 0) return invalid();
      return idempotent((accept) => {
        const list = exportsOf(owner);
        if (list.some(({ status }) => status === 'queued' || status === 'running')) return fail(409, 'CONFLICT', 'Já existe uma cópia em preparo.');
        const day = today();
        if (list.filter(({ createdAt }) => createdAt.slice(0, 10) === day).length >= EXPORTS_PER_DAY) return fail(429, 'RATE_LIMITED', 'Limite de pedidos do dia.', 3600);
        const item = { id: randomUUID(), status: 'queued', createdAt: new Date().toISOString(), expiresAt: null, bytes: null, failureCode: null };
        privacy.exports.set(owner.user.id, [item, ...list]);
        return accept({ exportId: item.id });
      });
    }
    if (area === 'exports' && exportId && req.method === 'POST') {
      const body = await readJson(req);
      if (!body || typeof body.password !== 'string' || body.password.length > 128 || Object.keys(body).length !== 1) return invalid();
      if (!isUuid(exportId)) return fail(404, 'NOT_FOUND', 'Não encontrado.');
      const item = exportsOf(owner).find(({ id }) => id === exportId);
      if (!item || item.status === 'expired' || item.status === 'deleted') return fail(404, 'NOT_FOUND', 'Não encontrado.');
      const check = passwordCheck(owner, body.password);
      if (check === 'limited') return fail(429, 'RATE_LIMITED', 'Muitas tentativas. Tente de novo mais tarde.', 900);
      if (check === 'wrong') return fail(422, 'PASSWORD_INVALID', 'Senha incorreta.');
      if (item.status !== 'ready') return fail(409, 'CONFLICT', 'A cópia ainda não está pronta.');
      const exp = Math.floor(Date.now() / 1000) + LINK_SECONDS;
      const u = `${TENANT}.${user.id}`;
      const sig = randomBytes(32).toString('hex');
      privacy.links.set(sig, { exportId, u, exp });
      return send(200, { url: `/v1/me/exports/${exportId}/download?exp=${exp}&u=${u}&sig=${sig}`, expiresAt: new Date(exp * 1000).toISOString() });
    }
    if (area === 'deletion' && req.method === 'POST' && !query) {
      const body = await readJson(req);
      if (!body || typeof body.password !== 'string' || body.password.length > 128 || Object.keys(body).length !== 1) return invalid();
      return idempotent((accept) => {
        const check = passwordCheck(owner, body.password);
        if (check === 'limited') return fail(429, 'RATE_LIMITED', 'Muitas tentativas. Tente de novo mais tarde.', 900);
        if (check === 'wrong') return fail(422, 'PASSWORD_INVALID', 'Senha incorreta.');
        // Na mesma hora: a conta fecha e todas as sessões caem. O e-mail antigo não entra mais.
        for (const open of sessions) open.revoked ||= open.email === user.email;
        people.delete(user.email);
        privacy.erased.push(user.id);
        return accept({ deletionId: randomUUID() });
      });
    }
    if (area === 'access-history' && req.method === 'GET') {
      const params = new URLSearchParams(query);
      const limit = params.has('limit') ? Number(params.get('limit')) : 50;
      const cursor = params.get('cursor');
      if (!Number.isInteger(limit) || limit < 1 || limit > 100 || (cursor !== null && !/^c\d{1,6}$/.test(cursor))) return invalid();
      const start = cursor === null ? 0 : Number(cursor.slice(1));
      const all = privacy.access.get(owner.user.id) ?? [];
      const items = all.slice(start, start + limit);
      return send(200, { items, nextCursor: start + limit < all.length ? `c${start + limit}` : null });
    }
    return fail(404, 'NOT_FOUND', 'Rota não encontrada.');
  }

  if (!req.url.startsWith('/v1/athletes/me/')) return fail(404, 'NOT_FOUND', 'Rota não encontrada.');
  if (!user.roles.athlete) return fail(403, 'FORBIDDEN', 'Você não tem acesso.');

  if (route === 'GET /v1/athletes/me/consents') return send(200, { consents: KINDS.map((kind) => consentOf(owner, kind)) });
  if (route === 'POST /v1/athletes/me/consents') {
    const body = await readJson(req);
    const { kind, textVersion, decision, eraseData } = body ?? {};
    if (!KINDS.includes(kind) || !Number.isInteger(textVersion) || textVersion < 1 || !['granted', 'declined', 'revoked'].includes(decision)) return invalid();
    if (eraseData !== undefined && typeof eraseData !== 'boolean') return invalid();
    if (eraseData && (decision !== 'revoked' || !ERASABLE.includes(kind))) return invalid(422);
    if (textVersion !== versionOf(kind)) {
      return fail(409, 'CONSENT_TEXT_STALE', 'O texto desta autorização mudou. Leia a nova versão.', null, [{ currentVersion: versionOf(kind) }]);
    }
    if (kind === 'bodyfat' && decision === 'granted') return fail(403, 'FEATURE_DISABLED', 'Esta função está desligada.');
    const { state, stale } = consentOf(owner, kind);
    const same = state === decision && !(decision === 'granted' && stale);
    const allowed = decision === 'granted' || (decision === 'declined' ? state === 'never' : state === 'granted');
    if (!same && !allowed) return fail(422, 'CONSENT_TRANSITION_INVALID', 'Esta mudança de autorização não é possível agora.');
    if (!same) owner.consents.set(kind, { state: decision, decidedAt: new Date().toISOString(), textVersion });
    if (!same) mirrorToPack(kind, decision); // HIST-ET-028
    if (!same && eraseData && kind === 'health') owner.injuries = [];
    return send(200, consentOf(owner, kind));
  }

  if (route === 'GET /v1/athletes/me/weeks/current') return send(200, weeks.get(session.email) ?? emptyWeek());

  if (route === 'GET /v1/athletes/me/profile') {
    return send(200, {
      athleteId: user.id, goal: 'strength', level: null, daysPerWeek: 4, minutesPerSession: 60, showOnBoard: owner.showOnBoard,
      equipment: owner.equipment, complete: false, missing: ['level'], bodyweightOnly: owner.equipment.length === 0,
    });
  }
  if (route === 'PUT /v1/athletes/me/preferences') {
    const body = await readJson(req);
    if (typeof body?.showOnBoard !== 'boolean' && !Array.isArray(body?.equipment)) return invalid();
    if (body.showOnBoard !== undefined) owner.showOnBoard = body.showOnBoard;
    if (body.equipment !== undefined) owner.equipment = body.equipment;
    return send(204);
  }

  if (route === 'GET /v1/athletes/me/marks') {
    const marks = owner.marks.filter((mark) => !owner.marks.some((other) => other.exerciseId === mark.exerciseId && other.measuredOn > mark.measuredOn));
    return send(200, { marks: marks.toSorted((a, b) => a.exerciseNamePt.localeCompare(b.exerciseNamePt)) });
  }
  if (req.method === 'PUT' && req.url.startsWith('/v1/athletes/me/marks/')) {
    const exerciseId = req.url.split('/').at(-1);
    const { oneRmKg, measuredOn, source, confirmUnusual } = (await readJson(req)) ?? {};
    const twoDecimals = typeof oneRmKg === 'number' && Math.round(oneRmKg * 100) / 100 === oneRmKg;
    if (!isUuid(exerciseId) || !twoDecimals || oneRmKg <= 0 || oneRmKg > 999 || !isDate(measuredOn) || !['tested', 'estimated'].includes(source)) return invalid();
    const found = EXERCISES.find(({ id }) => id === exerciseId);
    const reason = !found ? 'not_found' : found.archived ? 'archived' : found.kind === 'strength' ? null : 'not_strength';
    if (reason) return fail(422, 'MARK_EXERCISE_INVALID', 'Escolha um exercício de força do catálogo.', null, [{ reason }]);
    if (measuredOn > today()) return invalid(422);
    const previousKg = owner.marks.filter((mark) => mark.exerciseId === exerciseId).toSorted((a, b) => b.measuredOn.localeCompare(a.measuredOn))[0]?.oneRmKg ?? null;
    const tooMuch = previousKg !== null && Math.round(oneRmKg * 100) > Math.round(previousKg * 130);
    if ((oneRmKg > 300 || tooMuch) && confirmUnusual !== true) {
      return fail(409, 'MARK_CONFIRM_REQUIRED', 'Este valor está fora do comum. Confirme para salvar.', null, [{ oneRmKg, previousKg }]);
    }
    const mark = { exerciseId, exerciseNamePt: found.namePt, oneRmKg, measuredOn, source };
    owner.marks = [...owner.marks.filter((other) => other.exerciseId !== exerciseId || other.measuredOn !== measuredOn), mark];
    return send(200, mark);
  }

  // Lesões: dado de saúde. O aluno lê a lista vazia sem a autorização, e não escreve.
  const consentRequired = () => fail(403, 'CONSENT_REQUIRED', 'Falta a autorização do aluno para este dado.', null, [{ kinds: ['health'] }]);
  if (route === 'GET /v1/athletes/me/injuries') {
    const hiddenByConsent = !allows(owner, 'health');
    const order = (a, b) => a.status.localeCompare(b.status) || b.startedOn.localeCompare(a.startedOn) || b.id.localeCompare(a.id);
    return send(200, { injuries: hiddenByConsent ? [] : owner.injuries.toSorted(order), hiddenByConsent });
  }
  if (route === 'POST /v1/athletes/me/injuries') {
    const { region, patternCode = null, note = null, startedOn } = (await readJson(req)) ?? {};
    if (!REGIONS.includes(region) || !isDate(startedOn) || (note !== null && (typeof note !== 'string' || note.length > 300))) return invalid();
    if (!allows(owner, 'health')) return consentRequired();
    if (startedOn > today() || (patternCode !== null && !META.patterns.some(({ code }) => code === patternCode))) return invalid(422);
    if (owner.injuries.some((other) => other.status === 'active' && other.region === region && other.patternCode === patternCode)) {
      return fail(409, 'CONFLICT', 'Já existe um registro igual.');
    }
    const injury = { id: randomUUID(), region, patternCode, note, status: 'active', startedOn, closedOn: null, recordedBy: user.id };
    owner.injuries.push(injury);
    return send(201, injury);
  }
  if (req.method === 'PATCH' && req.url.startsWith('/v1/athletes/me/injuries/')) {
    const id = req.url.split('/').at(-1);
    const body = await readJson(req);
    if (!isUuid(id) || !body || Object.keys(body).length === 0 || (body.status !== undefined && body.status !== 'closed')) return invalid();
    if (!allows(owner, 'health')) return consentRequired();
    const injury = owner.injuries.find((other) => other.id === id);
    if (!injury) return fail(404, 'NOT_FOUND', 'Registro não encontrado.');
    const closedOn = body.closedOn ?? today();
    if (injury.status === 'closed' || (body.closedOn && !body.status) || closedOn < injury.startedOn || closedOn > today()) return invalid(422);
    if (body.status) Object.assign(injury, { status: 'closed', closedOn });
    if (body.note !== undefined) injury.note = body.note;
    return send(200, injury);
  }
  return fail(404, 'NOT_FOUND', 'Rota não encontrada.');
}).listen(PORT, '127.0.0.1', () => console.log(`mock-api em http://127.0.0.1:${PORT}`));
