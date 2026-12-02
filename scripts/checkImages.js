/* eslint-disable no-console -- script de terminal: el resultado se lee en pantalla, también en
   producción, donde el logger no escribe en la consola. */
const crypto = require('crypto');
const { PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const env = require('../src/config/env');
const { getS3Client, getBucketName, publicUrlFor } = require('../src/config/storage');

// Comprueba, de la primera pieza a la última, lo que necesita la subida de fotos en este
// servidor, y dice qué falla y cómo arreglarlo. Sube al bucket un archivo de prueba diminuto
// (en diagnostico/, no en catalogo/) y lo borra al terminar.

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

function warn(text, hint) {
  console.log(`! ${text}`);
  if (hint) {
    console.log(`  → ${hint}`);
  }
}

// sharp se carga aquí y no arriba: si sus binarios no sirven en esta máquina, el script
// explica el fallo en vez de cortarse con la traza.
async function checkSharp() {
  try {
    // eslint-disable-next-line global-require
    const sharp = require('sharp');
    const image = await sharp({
      create: {
        width: 8, height: 8, channels: 3, background: '#0a3d62',
      },
    }).webp().toBuffer();
    ok(`sharp funciona (libvips ${sharp.versions.vips}, ${sharp.concurrency()} hilos)`);
    return image;
  } catch (err) {
    fail(
      `sharp no funciona: ${err.message.split('\n')[0]}`,
      `Ejecuta "npm ci --omit=dev" en este servidor y no copies node_modules desde otro equipo. sharp necesita Node 20.9 o superior; aquí hay ${process.version}.`,
    );
    return null;
  }
}

async function checkBucket(image) {
  if (!env.r2AccessKeyId || !env.r2SecretAccessKey) {
    fail(
      'Faltan R2_ACCESS_KEY_ID o R2_SECRET_ACCESS_KEY en el .env.',
      'Crea un token S3 en Cloudflare: R2 → Manage R2 API Tokens → Create API token (Object Read & Write sobre el bucket lamarjoyeria). Pon las dos claves en el .env y reinicia.',
    );
    return;
  }
  const path = `diagnostico/${crypto.randomUUID()}.webp`;
  const bucket = getBucketName();
  let s3;
  try {
    s3 = getS3Client();
  } catch (err) {
    fail(`El almacenamiento no está configurado: ${err.message}`, 'Revisa R2_BUCKET_NAME, R2_ACCESS_KEY_ID y R2_SECRET_ACCESS_KEY en el .env.');
    return;
  }

  try {
    await s3.send(new PutObjectCommand({
      Bucket: bucket, Key: path, Body: image, ContentType: 'image/webp',
    }));
    ok(`Escritura en el bucket ${bucket} (Cloudflare R2)`);
  } catch (err) {
    fail(
      `No se puede escribir en el bucket: ${err.message}`,
      'El token de R2 necesita permiso Object Read & Write sobre este bucket, y R2_ENDPOINT debe ser el de tu cuenta (https://<account-id>.r2.cloudflarestorage.com).',
    );
    return;
  }

  if (!env.r2PublicUrl) {
    warn(
      'Falta R2_PUBLIC_URL: las fotos se suben, pero el navegador no podrá verlas.',
      'Activa la URL pública en Cloudflare: R2 → bucket lamarjoyeria → Settings → Public Development URL (Enable), o conecta un dominio personalizado. Pon esa URL en R2_PUBLIC_URL (sin barra final) y reinicia.',
    );
  } else {
    try {
      const res = await fetch(publicUrlFor(path));
      if (res.ok && res.headers.get('content-type') === 'image/webp') {
        ok('Lectura pública de las fotos');
      } else {
        fail(
          `Las fotos no se pueden ver desde fuera (HTTP ${res.status}).`,
          'Comprueba que R2_PUBLIC_URL es la URL pública del bucket (pub-*.r2.dev o tu dominio) y que el acceso público está activado.',
        );
      }
    } catch (err) {
      fail(`No se pudo comprobar la lectura pública: ${err.message}`);
    }
  }

  try {
    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: path }));
    ok('Borrado de fotos del bucket');
  } catch (err) {
    fail(
      `No se puede borrar del bucket: ${err.message}`,
      `El token debe permitir borrar (Object Read & Write). El archivo de prueba quedó en ${path}.`,
    );
  }
}

async function checkImages() {
  const image = await checkSharp();
  if (image) {
    await checkBucket(image);
  }
  console.log(process.exitCode ? '\nHay algo que corregir.' : '\nTodo listo para subir fotos.');
}

checkImages().catch((err) => fail(`Error inesperado: ${err.message}`));
