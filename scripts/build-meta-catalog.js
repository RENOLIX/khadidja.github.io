// Builds the Meta (Facebook / Instagram) product catalogue from the live shop.
// Output: meta/catalogue.csv (feed read by Commerce Manager) and meta/photos/*.jpg.
// Photos are stored as WebP data URLs in Firestore; Meta needs public JPEG links.
// Usage: npm install --no-save sharp && node scripts/build-meta-catalog.js
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const SITE = 'https://khadidja.shop';
const REST = 'https://firestore.googleapis.com/v1/projects/khadidja-boutique/databases/(default)/documents';
const OUT = path.join(__dirname, '..', 'meta');
const PHOTOS = path.join(OUT, 'photos');
const STATE = path.join(OUT, 'photos.json');
const MAX_PHOTOS = 6;
const COLUMNS = ['id','title','description','availability','condition','price','link','image_link','additional_image_link','brand','color','size','gender','age_group','google_product_category','product_type'];
const CATEGORIES = {
  'robes-de-soiree': ['Apparel & Accessories > Clothing > Dresses', 'Robes de soirée'],
  'robes-grande-taille': ['Apparel & Accessories > Clothing > Dresses', 'Robes grande taille'],
  'bijoux-accessoires': ['Apparel & Accessories', 'Bijoux et accessoires'],
  'chaussures-sacs': ['Apparel & Accessories', 'Chaussures et sacs'],
  'sous-vetements': ['Apparel & Accessories > Clothing > Underwear & Socks', 'Sous-vêtements']
};

const clean = text => String(text ?? '').replace(/\s+/g, ' ').trim();
const capital = text => text.charAt(0).toLocaleUpperCase('fr') + text.slice(1);
// "rosse" is a recurring typing mistake for "rose" in the admin.
const colorName = color => capital(clean(color).toLocaleLowerCase('fr').replace(/\brosse\b/g, 'rose'));

function decode(value) {
  if (!value) return undefined;
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(decode);
  if ('integerValue' in value) return Number(value.integerValue);
  if ('nullValue' in value) return null;
  return Object.values(value)[0];
}

// The id is the one the pixel sends (content_ids), so ads can match visits to products.
function feedRow(product, photos) {
  // Payment or exchange promises typed in Arabic after a name do not belong in a title.
  const name = capital(clean(String(product.name || '').replace(/[\u0600-\u06FF]+/g, ' '))) || 'Robe de soirée';
  const color = colorName(product.color);
  const title = color ? `${name} – ${color}` : name;
  // The sentence describing the dress comes first, the Arabic payment note after it.
  const arabicOnly = text => /[\u0600-\u06FF]/.test(text) && !/[a-z]/i.test(text) ? 1 : 0;
  const description = [...new Set([clean(product.description), clean(product.details)])].filter(Boolean)
    .sort((a, b) => arabicOnly(a) - arabicOnly(b)).join(' · ') || title;
  const [listed, type] = CATEGORIES[product.category] || CATEGORIES['robes-de-soiree'];
  const google = /combinaison/i.test(name) ? 'Apparel & Accessories > Clothing > One-Pieces'
    : /ensemble/i.test(name) ? 'Apparel & Accessories > Clothing > Outfit Sets' : listed;
  return {
    id: product.id, title: title.slice(0, 200), description: description.slice(0, 5000),
    availability: product.stock === 0 ? 'out of stock' : 'in stock', condition: 'new',
    price: `${Number(product.price).toFixed(2)} DZD`,
    link: `${SITE}/produit/?id=${encodeURIComponent(product.id)}`,
    image_link: photos[0], additional_image_link: photos.slice(1).join(','),
    brand: 'Khadidja Boutique', color, size: (product.sizes || []).join(', '),
    gender: 'female', age_group: 'adult', google_product_category: google, product_type: type
  };
}

const csvCell = value => `"${String(value ?? '').replace(/"/g, '""')}"`;
const toCsv = rows => [COLUMNS.join(','), ...rows.map(row => COLUMNS.map(key => csvCell(row[key])).join(','))].join('\n') + '\n';
const isListed = product => product.active !== false && product.archived !== true && Number(product.price) > 0;

async function request(url, options) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, {...options, signal: AbortSignal.timeout(30000)});
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return await response.json();
    } catch (error) {
      if (attempt === 5) throw new Error(`Firestore : ${error.cause?.code || error.message}`);
      await new Promise(resolve => setTimeout(resolve, attempt * 1500));
    }
  }
}

async function list(collection, fields) {
  const rows = await request(`${REST}:runQuery`, {method:'POST', body:JSON.stringify({structuredQuery:{from:[{collectionId:collection}], select:{fields:fields.map(fieldPath => ({fieldPath}))}}})});
  return rows.filter(row => row.document).map(({document}) => ({
    ...Object.fromEntries(Object.entries(document.fields || {}).map(([key, value]) => [key, decode(value)])),
    id: document.name.split('/').pop(), updateTime: document.updateTime
  }));
}

async function main() {
  const sharp = require('sharp');
  const [allProducts, gallery] = await Promise.all([
    list('products', ['name','description','details','color','sizes','price','category','stock','active','archived']),
    list('productImages', ['productId','position'])
  ]);
  const products = allProducts.filter(isListed).sort((a, b) => a.id < b.id ? -1 : 1);
  // An empty answer must never wipe the catalogue used by running ads.
  if (!products.length) throw new Error('Aucun produit en ligne : catalogue laissé tel quel.');

  fs.mkdirSync(PHOTOS, {recursive:true});
  const before = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : {};
  const state = {};
  const wanted = products.flatMap(product => [
    {product, key:`products/${product.id}`, field:'cover', updateTime:product.updateTime},
    ...gallery.filter(image => image.productId === product.id).sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
      .map(image => ({product, key:`productImages/${image.id}`, field:'data', updateTime:image.updateTime}))
  ].slice(0, MAX_PHOTOS));

  async function photo({product, key, field, updateTime}) {
    const known = before[key];
    if (known?.updateTime === updateTime && fs.existsSync(path.join(PHOTOS, known.file))) { state[key] = known; return; }
    const document = await request(`${REST}/${key}?mask.fieldPaths=${field}`);
    const source = document.fields?.[field]?.stringValue || '';
    const match = /^data:image\/[a-z+.-]+;base64,(.+)$/s.exec(source);
    if (!match) return;
    // The name follows the picture: a new photo gets a new link, so Meta downloads it again.
    const file = `${product.id}-${crypto.createHash('sha1').update(source).digest('hex').slice(0, 10)}.jpg`;
    const target = path.join(PHOTOS, file);
    if (!fs.existsSync(target)) {
      const image = sharp(Buffer.from(match[1], 'base64')).rotate().flatten({background:'#ffffff'});
      const {width, height} = await image.metadata();
      // Meta refuses pictures under 500 px.
      const scale = Math.max(1, 500 / Math.min(width, height));
      if (scale > 1) image.resize(Math.ceil(width * scale), Math.ceil(height * scale));
      await image.jpeg({quality:85, mozjpeg:true}).toFile(target);
    }
    state[key] = {updateTime, file};
  }
  const queue = [...wanted];
  await Promise.all(Array.from({length:6}, async () => { while (queue.length) await photo(queue.shift()); }));

  const rows = [], skipped = [];
  for (const product of products) {
    const files = [...new Set(wanted.filter(item => item.product === product).map(item => state[item.key]?.file).filter(Boolean))];
    if (files.length) rows.push(feedRow(product, files.map(file => `${SITE}/meta/photos/${file}`)));
    else skipped.push(product.id);
  }
  if (!rows.length) throw new Error('Aucune photo lisible : catalogue laissé tel quel.');
  fs.writeFileSync(path.join(OUT, 'catalogue.csv'), toCsv(rows));
  fs.writeFileSync(STATE, JSON.stringify(Object.fromEntries(Object.entries(state).sort(([a], [b]) => a < b ? -1 : 1)), null, 1) + '\n');
  const used = new Set(Object.values(state).map(item => item.file));
  for (const file of fs.readdirSync(PHOTOS)) if (!used.has(file)) fs.unlinkSync(path.join(PHOTOS, file));
  console.log(`${rows.length} produits (${rows.filter(row => row.availability === 'in stock').length} en stock), ${used.size} photos.`);
  if (skipped.length) console.warn(`Sans photo, laissés de côté : ${skipped.join(', ')}`);
}

module.exports = {feedRow, toCsv, isListed, COLUMNS};
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
