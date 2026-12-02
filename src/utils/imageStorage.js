const crypto = require('crypto');
const {
  PutObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
} = require('@aws-sdk/client-s3');
const { getS3Client, getBucketName, publicUrlFor } = require('../config/storage');
const { optimizeImage } = require('./optimizeImage');

// Carpeta del bucket donde viven las fotos del catálogo. Las ya migradas a mano y
// las que sube el panel comparten sitio y nombre: catalogo/<id-del-artículo>.webp.
const CATALOG_PREFIX = 'catalogo';

// Sube la foto y devuelve la URL pública (`url`, la que pintan los frontends) y la ruta
// dentro del bucket (`path`, la que hace falta para borrarla después). Siempre se guarda
// como WebP de 5 MB o menos (ver optimizeImage). Con `articleId` el nombre es el del
// artículo (así una foto nueva sobrescribe la anterior en el mismo sitio); sin él se
// usa un nombre aleatorio.
async function uploadImage(file, articleId) {
  // El cliente se pide antes de convertir la foto: si no está configurado, el error
  // llega enseguida en vez de después de procesarla para nada.
  const s3 = getS3Client();
  const bucket = getBucketName();
  const image = await optimizeImage(file.buffer);
  const name = articleId ? String(articleId) : crypto.randomUUID();
  const path = `${CATALOG_PREFIX}/${name}.webp`;
  await s3.send(new PutObjectCommand({
    Bucket: bucket,
    Key: path,
    Body: image,
    ContentType: 'image/webp',
    // Como el nombre es el del artículo, al sustituir la foto cambia el contenido:
    // una hora basta para que el navegador recoja la nueva sin renunciar a la caché.
    CacheControl: 'public, max-age=3600',
  }));
  return { url: publicUrlFor(path), path };
}

// Borrar en S3/R2 no falla aunque la clave no exista: no hay que ignorar nada a mano.
async function deleteImage(path) {
  if (!path) {
    return;
  }
  await getS3Client().send(new DeleteObjectCommand({
    Bucket: getBucketName(),
    Key: path,
  }));
}

async function downloadImage(path) {
  const res = await getS3Client().send(new GetObjectCommand({
    Bucket: getBucketName(),
    Key: path,
  }));
  const bytes = await res.Body.transformToByteArray();
  return Buffer.from(bytes);
}

// Todas las claves bajo catalogo/, para casar fotos migradas con artículos.
async function listCatalogImages() {
  const s3 = getS3Client();
  const keys = [];
  let continuationToken;
  do {
    // eslint-disable-next-line no-await-in-loop
    const res = await s3.send(new ListObjectsV2Command({
      Bucket: getBucketName(),
      Prefix: `${CATALOG_PREFIX}/`,
      ContinuationToken: continuationToken,
    }));
    (res.Contents || []).forEach((obj) => keys.push(obj.Key));
    continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
  } while (continuationToken);
  return keys;
}

module.exports = {
  uploadImage, deleteImage, downloadImage, listCatalogImages, CATALOG_PREFIX,
};
