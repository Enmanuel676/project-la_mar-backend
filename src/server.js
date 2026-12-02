const env = require('./config/env');
const logger = require('./config/logger');
const connectDb = require('./config/db');
const app = require('./app');
const { schedulePurge } = require('./utils/purgeTrash');

async function start() {
  await connectDb();
  const server = app.listen(env.port, () => {
    logger.info(`Servidor escuchando en el puerto ${env.port} (${env.nodeEnv})`);
  });
  // Un puerto ocupado no es un fallo del código: se dice cuál y cómo seguir, y se
  // sale con código 1 para que PM2 lo reintente en vez de dejar el proceso colgado.
  // Sin este manejo, Express emite 'error' sin oyente y Node vuelca la traza (EADDRINUSE).
  server.on('error', (err) => {
    if (err && err.code === 'EADDRINUSE') {
      logger.error(`El puerto ${env.port} ya está en uso: libera ese puerto o cambia PORT en el .env y reinicia.`);
    } else {
      logger.error(`No se pudo abrir el puerto ${env.port}: ${err.message}`);
    }
    process.exit(1);
  });
  schedulePurge();
}

// Si no hay base de datos, arrancar a medias es peor que no arrancar: se sale con código 1
// y PM2 lo reinicia, dejando el motivo en el registro.
start().catch((err) => {
  logger.error(`No se pudo iniciar el servidor: ${err.message}`);
  process.exit(1);
});

// Una promesa rechazada sin capturar dejaría el servidor en un estado dudoso: se registra y
// se sale para que PM2 lo levante limpio.
process.on('unhandledRejection', (reason) => {
  logger.error(`Promesa rechazada sin capturar: ${reason}`);
  process.exit(1);
});
