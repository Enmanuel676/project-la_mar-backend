const { S3Client } = require('@aws-sdk/client-s3');
const env = require('./env');
const ApiError = require('../utils/ApiError');

let client;

// El cliente se crea la primera vez que se necesita, no al arrancar: así el servidor
// levanta aunque todavía no haya bucket configurado.
function getS3Client() {
  if (!env.r2BucketName || !env.r2AccessKeyId || !env.r2SecretAccessKey) {
    throw new ApiError(503, 'El almacenamiento de imágenes no está configurado.');
  }
  if (!client) {
    client = new S3Client({
      region: 'auto',
      endpoint: env.r2Endpoint,
      // Por ruta (endpoint/bucket/clave) y no por subdominio (bucket.endpoint/clave):
      // es la forma de la URL S3 de esta cuenta y no depende de DNS comodín.
      forcePathStyle: true,
      credentials: {
        accessKeyId: env.r2AccessKeyId,
        secretAccessKey: env.r2SecretAccessKey,
      },
    });
  }
  return client;
}

function getBucketName() {
  getS3Client();
  return env.r2BucketName;
}

// URL que pintan los frontends. R2 no sirve el endpoint S3 al navegador: hace falta
// la URL pública (r2.dev o dominio personalizado). Sin ella se cae al endpoint, que
// no es público, y scripts/checkImages.js avisa de que falta activarla.
function publicUrlFor(key) {
  const base = env.r2PublicUrl || `${env.r2Endpoint}/${env.r2BucketName}`;
  return `${base}/${key}`;
}

module.exports = { getS3Client, getBucketName, publicUrlFor };
