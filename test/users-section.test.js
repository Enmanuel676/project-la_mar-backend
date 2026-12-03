// Apartado de usuarios: regresión del 500 en GET /api/users (el virtual `name`
// se llamaba a sí mismo con usuarios sin firstName/lastName → RangeError) y
// cobertura de los resguardos del apartado: no cambiarse el propio rol,
// borrado de publicaciones al eliminar un usuario e invalidación de tokens al
// cambiar la contraseña. Usa una base de pruebas separada (la_mar_users_test)
// y la limpia al terminar: nunca toca la base de producción.
// Ejecutar con: npm test
process.env.JWT_SECRET = process.env.JWT_SECRET || 'secreto-de-pruebas-de-al-menos-32-caracteres';
process.env.MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/la_mar_test';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const app = require('../src/app');
const User = require('../src/models/user');
const Article = require('../src/models/article');

const SECRET = process.env.JWT_SECRET;
const TAG = `users-test-${Date.now()}-`;
let counter = 0;
const TEST_DB = 'mongodb://127.0.0.1:27017/la_mar_users_test';

function testEmail(prefix) {
  counter += 1;
  return `${TAG}${prefix}-${counter}@ejemplo.com`;
}

function signToken(userId, iat) {
  const payload = iat === undefined ? { _id: String(userId) } : { _id: String(userId), iat };
  return jwt.sign(payload, SECRET, { algorithm: 'HS256', expiresIn: '12h' });
}

let server;
let baseUrl;
let admin;
let adminToken;

async function request(method, path, { token, body } = {}) {
  const res = await fetch(baseUrl + path, {
    method,
    headers: Object.assign(
      {},
      token ? { Authorization: `Bearer ${token}` } : {},
      body ? { 'Content-Type': 'application/json' } : {},
    ),
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

before(async () => {
  await mongoose.connect(TEST_DB);
  await User.deleteMany({ email: new RegExp(`^${TAG}`) });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  admin = await User.createWithPassword({
    firstName: 'Test',
    lastName: 'Admin',
    email: testEmail('admin'),
    password: '12345678',
    role: 'admin',
  });
  adminToken = signToken(admin._id);
});

after(async () => {
  await User.deleteMany({ email: new RegExp(`^${TAG}`) });
  const ids = await Article.find({ name: new RegExp(`^${TAG}`) }).select('_id');
  await Article.deleteMany({ _id: { $in: ids.map((a) => a._id) } });
  await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect();
});

test('el virtual name no se desborda: sin firstName/lastName devuelve "Admin"', async () => {
  const user = new User({ email: testEmail('vacio'), password: '12345678' });
  assert.equal(user.name, 'Admin');
});

test('el virtual name usa el campo legacy sin desbordarse', async () => {
  // hydrate() equivale a cargar el documento desde MongoDB, donde los
  // usuarios legacy conservan el campo `name` fuera del schema.
  const user = User.hydrate({
    email: testEmail('legacy'),
    password: '12345678',
    firstName: '',
    lastName: '',
    name: 'Legado Ejemplo',
  });
  assert.equal(user.name, 'Legado Ejemplo');
});

test('GET /api/users no da 500 con un usuario sin nombre (regresión)', async () => {
  await User.createWithPassword({
    email: testEmail('sinnombre'),
    password: '12345678',
    role: 'user',
  });
  const { status, data } = await request('GET', '/api/users', { token: adminToken });
  assert.equal(status, 200);
  assert.ok(Array.isArray(data));
  const found = data.find((u) => u.email.startsWith(TAG));
  assert.ok(found);
  assert.equal(typeof found.name, 'string');
});

test('un admin no puede cambiarse su propio rol', async () => {
  const { status, data } = await request('PUT', `/api/users/${admin._id}`, {
    token: adminToken,
    body: { role: 'user' },
  });
  assert.equal(status, 400);
  assert.equal(data.message, 'No puedes cambiar tu propio rol.');
  const fresh = await User.findById(admin._id);
  assert.equal(fresh.role, 'admin');
});

test('eliminar un usuario borra también sus artículos', async () => {
  const victim = await User.createWithPassword({
    firstName: 'Borrar',
    lastName: 'Yo',
    email: testEmail('victima'),
    password: '12345678',
    role: 'user',
  });
  await Article.create({ name: `${TAG}articulo-1`, price: 10, owner: victim._id });
  await Article.create({ name: `${TAG}articulo-2`, price: 20, owner: victim._id });
  const { status } = await request('DELETE', `/api/users/${victim._id}`, { token: adminToken });
  assert.equal(status, 204);
  assert.equal(await Article.countDocuments({ owner: victim._id }), 0);
  assert.equal(await User.findById(victim._id), null);
});

test('cambiar la contraseña invalida los tokens anteriores', async () => {
  const user = await User.createWithPassword({
    firstName: 'Clave',
    lastName: 'Vieja',
    email: testEmail('clave'),
    password: '12345678',
    role: 'user',
  });
  const oldToken = signToken(user._id, Math.floor(Date.now() / 1000) - 120);
  const changed = await request('POST', `/api/users/${user._id}/change-password`, {
    token: adminToken,
    body: { password: 'otronuevaclave123' },
  });
  assert.equal(changed.status, 204);
  const withOld = await request('GET', '/api/users/me', { token: oldToken });
  assert.equal(withOld.status, 401);
  // Con la contraseña nueva se inicia sesión sin problema.
  const login = await request('POST', '/api/signin', {
    body: { email: user.email, password: 'otronuevaclave123' },
  });
  assert.equal(login.status, 200);
  assert.ok(login.data.token);
});
