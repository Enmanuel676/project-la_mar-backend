/* eslint-disable no-console -- script de terminal: el informe se lee en pantalla. */
const mongoose = require('mongoose');
const connectDb = require('../src/config/db');
const env = require('../src/config/env');
const { publicUrlFor } = require('../src/config/storage');
const Article = require('../src/models/article');
const { listCatalogImages } = require('../src/utils/imageStorage');

// Apunta los artículos que ya existen a las fotos ya subidas a mano a Cloudflare R2.
// Esas fotos viven en catalogo/ conservando su nombre (p. ej. el UUID que tenían en
// Google Cloud: catalogo/<uuid>.webp). Cada artículo se casa con su foto por, en este
// orden: el nombre de su foto anterior (imagePath o la URL guardada en image) y el id
// del artículo. Para cada artículo casado se reescriben `image` (URL pública nueva) e
// `imagePath` (la clave en R2). Con --dry-run solo informa, sin tocar la base de datos.
const DRY_RUN = process.argv.includes('--dry-run');

function stemOf(key) {
  const file = (key || '').split('/').pop() || '';
  const dot = file.lastIndexOf('.');
  return dot > 0 ? file.slice(0, dot) : file;
}

// Nombres por los que un artículo puede encontrar su foto en catalogo/: el de su
// foto anterior en GCS (imagePath: articles/<uuid>.webp, o la URL en image) y su id.
function candidateStems(article) {
  return [stemOf(article.imagePath), stemOf(article.image), article.id].filter(Boolean);
}

async function migrate() {
  if (!env.r2PublicUrl && !DRY_RUN) {
    console.log('Falta R2_PUBLIC_URL en el .env: sin URL pública las fotos nuevas no se verían.');
    console.log('Actívala en Cloudflare (R2 → lamarjoyeria → Settings → Public Development URL,');
    console.log('o conecta un dominio personalizado), ponla en R2_PUBLIC_URL y vuelve a ejecutar.');
    console.log('Mientras tanto puedes ver qué haría el script con: npm run images:migrate-r2 -- --dry-run');
    process.exitCode = 1;
    return;
  }

  await connectDb();

  // Sin la "carpeta" en sí (la clave catalogo/ a secas, si R2 la creó al subir).
  const keys = (await listCatalogImages()).filter((key) => !key.endsWith('/'));
  const byStem = new Map(keys.map((key) => [stemOf(key), key]));
  console.log(`${keys.length} foto(s) en catalogo/ del bucket ${env.r2BucketName}.`);

  const articles = await Article.find({});
  let updated = 0;
  let alreadyOk = 0;
  const withoutPhoto = [];
  const matchedKeys = new Set();

  // eslint-disable-next-line no-restricted-syntax
  for (const article of articles) {
    const key = candidateStems(article).map((stem) => byStem.get(stem)).find(Boolean);
    if (!key) {
      if (article.image) {
        withoutPhoto.push(article);
      }
      continue;
    }
    matchedKeys.add(key);
    const url = publicUrlFor(key);
    if (article.image === url && article.imagePath === key) {
      alreadyOk += 1;
      console.log(`- ${article.name} (${article.id}): ya apuntaba a R2`);
      continue;
    }
    console.log(`- ${article.name} (${article.id}): ${article.image || '(sin URL)'} → ${url}${DRY_RUN ? ' (simulación)' : ''}`);
    if (!DRY_RUN) {
      // timestamps: false, para que esto no cuente como una edición del artículo.
      // eslint-disable-next-line no-await-in-loop
      await Article.updateOne(
        { _id: article._id },
        { image: url, imagePath: key },
        { timestamps: false },
      );
    }
    updated += 1;
  }

  const orphans = keys.filter((key) => !matchedKeys.has(key));
  console.log(`\n${updated} artículo(s) ${DRY_RUN ? 'se actualizarían' : 'actualizados'}, ${alreadyOk} ya estaban bien.`);
  if (withoutPhoto.length) {
    console.log(`${withoutPhoto.length} artículo(s) con foto en la BD pero sin archivo en catalogo/ (no se tocan):`);
    withoutPhoto.forEach((a) => console.log(`  - ${a.name} (${a.id}): ${a.image}`));
  }
  if (orphans.length) {
    console.log(`${orphans.length} foto(s) en catalogo/ sin artículo que la reclame (no se tocan):`);
    orphans.forEach((key) => console.log(`  - ${key}`));
  }
  if (!env.r2PublicUrl && DRY_RUN) {
    console.log('\nOjo: R2_PUBLIC_URL está vacía, las URLs de arriba usan el endpoint S3 y no son públicas todavía.');
  }
}

migrate()
  .catch((err) => {
    console.error(`No se pudo completar la migración: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
