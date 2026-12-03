// Regresión del 404 del panel: las rutas que usa project-la_mar-administration
// deben existir en la API. No necesitan MongoDB: la validación (400) y la
// autenticación (401) responden antes de tocar la base de datos.
// Ejecutar con: npm test
process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-de-pruebas-de-al-menos-32-caracteres';
process.env.MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/la_mar_test';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../src/app');

let server;
let baseUrl;

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

async function request(method, path, body) {
  const res = await fetch(baseUrl + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

test('GET /api/config responde la retención de la papelera (antes 404)', async () => {
  const { status, data } = await request('GET', '/api/config');
  assert.equal(status, 200);
  assert.equal(typeof data.trashRetentionDays, 'number');
  assert.ok(data.trashRetentionDays > 0);
});

test('POST /api/signin y /api/signup existen: cuerpo vacío da 400, no 404', async () => {
  assert.equal((await request('POST', '/api/signin', {})).status, 400);
  assert.equal((await request('POST', '/api/signup', {})).status, 400);
});

test('los alias /api/auth/signin y /api/auth/signup también existen', async () => {
  assert.equal((await request('POST', '/api/auth/signin', {})).status, 400);
  assert.equal((await request('POST', '/api/auth/signup', {})).status, 400);
});

test('POST /api/users existe: sin sesión da 401, no 404', async () => {
  const { status } = await request('POST', '/api/users', {});
  assert.equal(status, 401);
});

test('control: una ruta inventada sigue dando 404 con mensaje JSON', async () => {
  const { status, data } = await request('GET', '/api/ruta-que-no-existe');
  assert.equal(status, 404);
  assert.equal(data.message, 'Recurso no encontrado.');
});
