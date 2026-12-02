/* eslint-disable no-console -- script de terminal: el resultado se lee en pantalla. */
const fs = require('fs');
const net = require('net');
const path = require('path');

// Revisión previa al arranque en ESTA máquina: dice qué falla y cómo arreglarlo
// antes de que el servidor se corte a medias. No arranca nada. Uso: npm run doctor.

const ROOT = path.resolve(__dirname, '..');

function ok(text) {
  console.log(`✓ ${text}`);
}

function fail(text, hint) {
  console.log(`✗ ${text}`);
  if (hint) {
    console.log(`  → ${hint}`);
  }
  process.exitCode = 1;
}

function checkEnvFile() {
  if (fs.existsSync(path.join(ROOT, '.env'))) {
    ok('.env existe');
    return true;
  }
  fail(
    'No hay archivo .env en la carpeta del backend.',
    'Créalo desde el ejemplo: cp .env.example .env (y pon un JWT_SECRET propio).',
  );
  return false;
}

let env = null;

function checkEnvVars() {
  try {
    // eslint-disable-next-line global-require
    env = require('../src/config/env');
    ok('Variables obligatorias definidas (MONGODB_URI, JWT_SECRET)');
  } catch (err) {
    fail(`Variables de entorno: ${err.message}`, 'Compara tu .env con .env.example, línea por línea.');
  }
}

// Un puerto está ocupado si alguien contesta al llamar: si nadie responde, está libre.
function checkPort(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port });
    socket.on('connect', () => {
      socket.destroy();
      fail(
        `El puerto ${port} ya está en uso.`,
        'Libera ese puerto o cambia PORT en el .env (en macOS el 5000 lo ocupa AirPlay Receiver).',
      );
      resolve();
    });
    socket.on('error', () => {
      ok(`Puerto ${port} libre`);
      resolve();
    });
  });
}

async function checkMongo(uri) {
  // eslint-disable-next-line global-require
  const mongoose = require('mongoose');
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
    await mongoose.disconnect();
    ok('MongoDB responde');
  } catch (err) {
    fail(
      `MongoDB no responde: ${err.message.split('\n')[0]}`,
      'Arranca MongoDB en local (p. ej. brew services start mongodb-community) o corrige MONGODB_URI en el .env.',
    );
  }
}

async function doctor() {
  checkEnvFile();
  checkEnvVars();
  if (env) {
    await checkPort(env.port);
    await checkMongo(env.mongoUri);
    console.log(`Orígenes permitidos: ${env.allowedOrigins.join(', ')}`);
  }
  console.log(process.exitCode ? '\nHay algo que corregir (arriba dice el qué y el cómo).' : '\nTodo listo para arrancar: npm run dev.');
}

doctor().catch((err) => fail(`Error inesperado: ${err.message}`));
