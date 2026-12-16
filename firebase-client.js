// Firebase's web configuration is public. Access is controlled by Firestore rules.
window.KB_CATALOG_READY = false;
const KB_FIREBASE_CONFIG = {
  apiKey: 'AIzaSyDyyCv7wtrUxEH5W-DIUI4Hf_xdKPkIzoU',
  authDomain: 'khadidja-boutique.firebaseapp.com',
  projectId: 'khadidja-boutique',
  storageBucket: 'khadidja-boutique.firebasestorage.app',
  messagingSenderId: '511031347289',
  appId: '1:511031347289:web:2e75539ad2671259ccc948'
};
const KB_SDK_URL = 'https://www.gstatic.com/firebasejs/12.19.0/';
window.KB_FIREBASE_CONFIG = KB_FIREBASE_CONFIG;
window.KB = {serverTime: () => firebase.firestore.FieldValue.serverTimestamp()};
function kbStartFirebase() {
  if (!firebase.apps.length) firebase.initializeApp(KB_FIREBASE_CONFIG);
  KB.db = firebase.firestore();
  KB.auth = firebase.auth();
  return KB;
}
function kbLoadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src; script.async = true;
    script.onload = resolve;
    script.onerror = () => { script.remove(); reject(new Error('Connexion impossible. Vérifiez votre connexion internet puis réessayez.')); };
    document.head.append(script);
  });
}
// The storefront shows its pages without the Firebase SDK (about 500 KB).
// It is only needed to place an order, so it loads in the background or on demand.
let kbFirebaseReady = null;
KB.ready = () => {
  if (!kbFirebaseReady) kbFirebaseReady = (async () => {
    if (!window.firebase?.firestore) {
      if (!window.firebase?.initializeApp) await kbLoadScript(KB_SDK_URL + 'firebase-app-compat.js');
      await Promise.all([kbLoadScript(KB_SDK_URL + 'firebase-auth-compat.js'), kbLoadScript(KB_SDK_URL + 'firebase-firestore-compat.js')]);
    }
    return kbStartFirebase();
  })().catch(error => { kbFirebaseReady = null; throw error; });
  return kbFirebaseReady;
};
if (window.firebase?.firestore) { kbStartFirebase(); kbFirebaseReady = Promise.resolve(KB); }

// Public geography only; shipment requests still require Firebase admin authentication.
KB.yalidine = (() => {
  const url = 'https://script.google.com/macros/s/AKfycbyRVMZuK2GzQjsklwFXGYJnMfuU-GfqTrg3VBY98T-yhUbkUfyDw9MYT83b4WO46tSU/exec';
  const reads = new Map();
  function request(mode, values = {}, post = false) {
    return new Promise((resolve, reject) => {
      const requestId = crypto.randomUUID();
      const frame = document.createElement('iframe');
      frame.hidden = true; frame.name = 'yalidine-' + requestId;
      let form, done = false;
      const finish = (error, result) => {
        if (done) return; done = true;
        clearTimeout(timer); window.removeEventListener('message', receive);
        frame.remove(); form?.remove();
        error ? reject(error) : resolve(result);
      };
      function receive(event) {
        const trusted = event.origin === 'https://script.google.com' || /^https:\/\/(?:[a-z0-9-]+[.-])?script\.googleusercontent\.com$/.test(event.origin);
        if (!trusted || event.data?.requestId !== requestId || event.data?.type !== 'yalidine-' + mode) return;
        finish(event.data.ok ? null : new Error(event.data.error || 'Réponse Yalidine invalide.'), event.data);
      }
      const timer = setTimeout(() => finish(new Error(post ? 'La confirmation tarde à arriver. Consultez cette commande avant de relancer un envoi.' : 'Chargement Yalidine indisponible. Réessayez.')), 25000);
      window.addEventListener('message', receive);
      const fields = {...values, mode, origin: location.origin, requestId};
      document.body.append(frame);
      if (post) {
        form = document.createElement('form'); form.method = 'POST'; form.action = url; form.target = frame.name; form.hidden = true;
        for (const [name, value] of Object.entries(fields)) { const input = document.createElement('input'); input.name = name; input.value = value; form.append(input); }
        document.body.append(form); form.submit();
      } else frame.src = url + '?' + new URLSearchParams(fields);
    });
  }
  function read(mode, values = {}) {
    const key = mode + JSON.stringify(values);
    if (!reads.has(key)) reads.set(key, request(mode, values).catch(error => { reads.delete(key); throw error; }));
    return reads.get(key);
  }
  function localCommunes(wilaya) {
    const id = Number(wilaya);
    const list = window.KB_COMMUNES?.[id];
    if (!Number.isInteger(id) || id < 1 || id > 58 || !Array.isArray(list)) throw new Error('Liste des communes indisponible. Actualisez la page.');
    return list;
  }
  return {request, localCommunes, communes: async wilaya => localCommunes(wilaya), fees: wilaya => request('fees', {wilaya}).then(r => r.fees), centers: () => read('centers').then(r => r.centers)};
})();

const KB_REST = 'https://firestore.googleapis.com/v1/projects/khadidja-boutique/databases/(default)/documents';
const KB_CACHE_KEY = 'khadidja-catalog-v2';
// Text only: photos are fetched one by one when they come into view.
const KB_LIST_FIELDS = ['name','short','description','details','color','swatch','sizes','price','category','stock','url','active','archived'];
const KB_PLACEHOLDER = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 3 4%22%3E%3Crect width=%223%22 height=%224%22 fill=%22%23eeeeee%22/%3E%3C/svg%3E';
const kbPlaceholder = id => KB_PLACEHOLDER + '#kb=' + encodeURIComponent(id);
function kbValue(value) {
  if (!value) return undefined;
  if ('stringValue' in value) return value.stringValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return Number(value.doubleValue);
  if ('booleanValue' in value) return value.booleanValue;
  if ('timestampValue' in value) return value.timestampValue;
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(kbValue);
  if ('mapValue' in value) return kbFields(value.mapValue.fields);
  return null;
}
function kbFields(fields = {}) { return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, kbValue(value)])); }
async function kbQuery(structuredQuery) {
  const response = await fetch(KB_REST + ':runQuery', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({structuredQuery})});
  if (!response.ok) throw new Error('Catalogue indisponible (' + response.status + ')');
  return (await response.json()).filter(row => row.document).map(row => ({id: row.document.name.split('/').pop(), _v: row.document.updateTime, ...kbFields(row.document.fields)}));
}
async function kbDoc(path, fields) {
  const response = await fetch(KB_REST + '/' + path + (fields ? '?' + fields.map(field => 'mask.fieldPaths=' + field).join('&') : ''));
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('Lecture impossible (' + response.status + ')');
  return kbFields((await response.json()).fields);
}

// Product photos: memory, then the browser's photo cache, then Firestore (light preview first).
const kbPhotoSrc = new Map(), kbPhotoJobs = new Map();
const kbPhotoKey = product => '/__khadidja-photo/' + encodeURIComponent(product.id) + '/' + encodeURIComponent(product._v || '');
let kbPhotoStore = null;
function kbPhotoCache() {
  if (!kbPhotoStore) kbPhotoStore = 'caches' in window ? caches.open('khadidja-photos-v1').catch(() => null) : Promise.resolve(null);
  return kbPhotoStore;
}
function kbLoadPhoto(product) {
  const key = kbPhotoKey(product);
  if (!kbPhotoJobs.has(key)) kbPhotoJobs.set(key, (async () => {
    const store = await kbPhotoCache();
    const hit = store && await store.match(key).catch(() => null);
    let src = hit ? await hit.text() : '';
    if (!src) {
      src = (await kbDoc('products/' + product.id, ['thumb']))?.thumb || '';
      if (!src) src = (await kbDoc('products/' + product.id, ['cover']))?.cover || '';
      if (/^data:image\//.test(src) && store) store.put(key, new Response(src)).catch(() => {});
    }
    if (!/^(data:image\/|\/assets\/)/.test(src)) throw new Error('Photo indisponible');
    kbPhotoSrc.set(key, src);
    return src;
  })().catch(error => { kbPhotoJobs.delete(key); throw error; }));
  return kbPhotoJobs.get(key);
}
function kbFillPhoto(img) {
  const marker = img.getAttribute('src') || '';
  const id = decodeURIComponent(marker.split('#kb=')[1] || '');
  const product = typeof PRODUCTS !== 'undefined' && PRODUCTS.find(p => p.id === id);
  if (!product) return;
  kbLoadPhoto(product).then(src => {
    product.images = product.images.map(image => image === kbPlaceholder(product.id) ? src : image);
    document.querySelectorAll('img').forEach(other => { if (other.getAttribute('src') === marker) other.src = src; });
  }).catch(() => { /* The grey placeholder stays. */ });
}
const kbPhotoObserver = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
  entries.forEach(entry => { if (entry.isIntersecting) { kbPhotoObserver.unobserve(entry.target); kbFillPhoto(entry.target); } });
}, {rootMargin: '600px 0px'}) : null;
function kbWatchPhotos(rootNode = document) {
  rootNode.querySelectorAll?.('img[src*="#kb="]').forEach(img => kbPhotoObserver ? kbPhotoObserver.observe(img) : kbFillPhoto(img));
}
new MutationObserver(records => records.forEach(record => record.addedNodes.forEach(node => {
  if (node.nodeType !== 1) return;
  if (node.matches('img[src*="#kb="]')) kbWatchPhotos(node.parentNode); else kbWatchPhotos(node);
}))).observe(document.documentElement, {childList: true, subtree: true});

function kbProduct(data) {
  const product = {
    id: data.id,
    _v: data._v || '',
    name: String(data.name || ''),
    short: String(data.short || data.name || ''),
    description: String(data.description || ''),
    details: String(data.details || ''),
    color: String(data.color || ''),
    swatch: /^#[0-9a-f]{6}$/i.test(data.swatch || '') ? data.swatch : '#d8d8d8',
    sizes: Array.isArray(data.sizes) ? data.sizes.map(String) : [],
    price: Number(data.price || 0),
    category: window.KB_CATEGORY(data.category).id,
    stock: window.KB_STOCK(data),
    images: [],
    url: data.url && data.url.startsWith('/produit/') ? data.url : `/produit/?id=${encodeURIComponent(data.id)}`,
    // Archived products stay in the admin only.
    active: data.active !== false && data.archived !== true,
    archived: data.archived === true,
    _source: null
  };
  product.images = [kbPhotoSrc.get(kbPhotoKey(product)) || kbPlaceholder(product.id)];
  product._source = {name:product.name,short:product.short,description:product.description,details:product.details,color:product.color};
  return product;
}
function kbShowCatalog(list) {
  PRODUCTS.splice(0, PRODUCTS.length, ...list.map(kbProduct));
  window.KB_CATALOG_READY = true;
}
function kbReadCache() {
  try { const cache = JSON.parse(localStorage.getItem(KB_CACHE_KEY)); return Array.isArray(cache?.products) ? cache.products : null; } catch { return null; }
}
function kbWriteCache(products) {
  try { localStorage.removeItem('khadidja-catalog-v1'); localStorage.setItem(KB_CACHE_KEY, JSON.stringify({savedAt: Date.now(), products})); } catch { /* The shop still works without a cache. */ }
}
async function kbPrunePhotos(products) {
  const store = await kbPhotoCache(); if (!store) return;
  const keep = new Set(products.map(product => new URL(kbPhotoKey(product), location.origin).href));
  for (const request of await store.keys()) if (!keep.has(request.url)) store.delete(request);
}

// Show the last known catalogue at once, before any network request.
const kbCached = typeof PRODUCTS !== 'undefined' ? kbReadCache() : null;
if (typeof PRODUCTS !== 'undefined') {
  if (kbCached) kbShowCatalog(kbCached);
  else PRODUCTS.splice(0, PRODUCTS.length);
}

async function kbProductGallery(productId) {
  const photos = await kbQuery({from:[{collectionId:'productImages'}], where:{fieldFilter:{field:{fieldPath:'productId'}, op:'EQUAL', value:{stringValue:productId}}}});
  return photos.sort((a, b) => a.position - b.position).map(photo => photo.data).filter(src => /^data:image\//.test(src || ''));
}

// Re-draw the page with fresh data, keeping what the visitor already chose or typed.
function kbRefreshPage() {
  if (typeof render !== 'function') return;
  // Never redraw over an open "Acheter maintenant" form.
  if (document.querySelector('#buy-now-panel:not([hidden])')) return;
  const form = document.querySelector('#checkout-form');
  if (form && [...form.elements].some(field => field.value && !['radio','checkbox','hidden','submit','button'].includes(field.type) && field.tagName !== 'BUTTON')) return;
  const size = document.querySelector('[data-size][aria-pressed="true"]')?.dataset.size;
  const quantity = Number(document.querySelector('#product-qty')?.textContent || 1);
  render();
  if (size) document.querySelector(`[data-size="${CSS.escape(size)}"]`)?.click();
  for (let i = 1; i < quantity; i++) document.querySelector('[data-qty="plus"]')?.click();
}

async function loadKhadidjaCatalog() {
  let needsRender = !kbCached;
  const page = document.body.dataset.page;
  const productId = document.body.dataset.productId || new URLSearchParams(location.search).get('id');
  const gallery = page === 'product' && productId ? kbProductGallery(productId).catch(error => { console.warn('Photos indisponibles', error); return []; }) : null;
  try {
    const [settings, list] = await Promise.all([
      kbDoc('settings/catalog'),
      kbQuery({from:[{collectionId:'products'}], select:{fields:KB_LIST_FIELDS.map(fieldPath => ({fieldPath}))}})
    ]);
    const products = settings?.ready ? list : [];
    kbWriteCache(products);
    kbPrunePhotos(products).catch(() => {});
    if (!kbCached || JSON.stringify(kbCached) !== JSON.stringify(products)) { kbShowCatalog(products); needsRender = true; }
  } catch (error) {
    console.error('Catalogue Firebase indisponible', error);
    if (!kbCached) { PRODUCTS.splice(0, PRODUCTS.length); window.KB_CATALOG_ERROR = true; needsRender = true; }
  } finally {
    window.KB_CATALOG_READY = true;
  }
  const product = gallery && PRODUCTS.find(p => p.id === productId);
  if (product) {
    const photos = await gallery;
    if (photos.length) { product.images = photos; needsRender = true; }
  }
  if (needsRender) kbRefreshPage();
}
document.addEventListener('DOMContentLoaded', () => {
  if (typeof PRODUCTS === 'undefined') return;
  loadKhadidjaCatalog();
  // Prepare the order connection in the background on the order page.
  if (document.body.dataset.page === 'checkout') KB.ready().catch(() => {});
});
