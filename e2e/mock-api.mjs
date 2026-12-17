// API de mentira para o teste de ponta a ponta. CORS aberto: use só em teste.
import { createServer } from 'node:http';

const PORT = 4316;
const EMAIL = 'aluno@exemplo.test';
const PASSWORD = 'senha-de-teste-10';

createServer(async (req, res) => {
  const send = (status, body) => {
    res.writeHead(status, {
      'content-type': 'application/json',
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization, content-type, x-evo-client',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
    });
    res.end(body === undefined ? undefined : JSON.stringify(body));
  };
  const fail = (status, code, message) => send(status, { error: { code, message, requestId: 'mock' } });

  if (req.method === 'OPTIONS') return send(204);
  if (req.method === 'GET' && req.url === '/healthz') return send(200, { ok: true });
  if (req.method === 'POST' && req.url === '/v1/auth/login') {
    let text = '';
    for await (const chunk of req) text += chunk;
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      return fail(400, 'VALIDATION_FAILED', 'Conteúdo inválido.');
    }
    if (body.client !== 'mobile' || req.headers['x-evo-client'] !== 'mobile/0.1.0') return fail(400, 'VALIDATION_FAILED', 'Cliente inválido.');
    if (body.email !== EMAIL || body.password !== PASSWORD) return fail(401, 'AUTH_INVALID_CREDENTIALS', 'E-mail ou senha incorretos.');
    return send(200, {
      token: 'token-de-teste-do-mock',
      user: { id: '00000000-0000-7000-8000-000000000001', name: 'Aluno Exemplo', email: EMAIL, roles: { admin: false, coach: false, athlete: true } },
      team: { name: 'Equipe Exemplo', accentHex: null },
    });
  }
  return fail(404, 'NOT_FOUND', 'Rota não encontrada.');
}).listen(PORT, '127.0.0.1', () => console.log(`mock-api em http://127.0.0.1:${PORT}`));
