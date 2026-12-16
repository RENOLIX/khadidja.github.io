const root = document.querySelector('#admin-root');
const SITE_BASE = location.hostname.endsWith('github.io') ? '/khadidja.github.io' : '';
function loadYalidineCenters(){ return KB.yalidine.centers(); }
let yalidineBusy = false;
let deletingOrder = null;
const sizesAvailable = [...Array.from({length:13}, (_,i) => String(34+i*2)), 'TU'];
const statuses = {nouvelle:'Nouvelle', expediee:'Expédiée', livree:'Livrée', annulee:'Annulée', injoignable:'Injoignable'};
const state = {user:null, role:null, tab:'dashboard', orderId:null, products:[], orders:[], staff:[], editor:null, editorImages:[], stopOrders:null, busy:false, productView:'current'};
const isArchived = product => product?.archived === true;
const isOnline = product => product?.active !== false && !isArchived(product);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const image = value => /^(data:image\/(webp|png|jpeg);base64,|\/assets\/)/.test(value || '') ? (value.startsWith('/') ? SITE_BASE+value : value) : '';
const money = value => new Intl.NumberFormat('fr-DZ').format(Number(value || 0))+' DA';
const stockLabel = product => {
  const quantity=KB_STOCK(product);
  return quantity===null?'Stock à renseigner':quantity===0?'Rupture de stock':quantity<=5?`Stock faible · ${quantity} restant${quantity>1?'s':''}`:`${quantity} en stock`;
};
const when = value => value?.toDate ? value.toDate().toLocaleString('fr-DZ') : '—';
const COLOR_ALIASES = {'bleu turquoise':'#30d5c8','turquoise':'#40e0d0','bleu pétrole':'#005f6a','bleu roi':'#4169e1','bleu ciel':'#87ceeb','bleu marine':'#000080','bleu gris':'#7289a1','bleu':'#0000ff','rouge':'#ff0000','bordeaux':'#800020','rose':'#ffc0cb','rose poudré':'#e8c4c4','fuchsia':'#ff00ff','violet':'#800080','mauve':'#e0b0ff','orange':'#ffa500','jaune':'#ffff00','vert':'#008000','vert émeraude':'#50c878','vert olive':'#808000','kaki':'#c3b091','beige':'#f5f5dc','nude':'#eadbd7','marron':'#8b4513','chocolat':'#7b3f00','noir':'#000000','blanc':'#ffffff','gris':'#808080','argent':'#c0c0c0','doré':'#d4af37'};
function colorToHex(value){const raw=String(value||'').trim().toLowerCase();if(COLOR_ALIASES[raw])return COLOR_ALIASES[raw];if(/^#[0-9a-f]{6}$/i.test(raw))return raw;const probe=document.createElement('canvas').getContext('2d');probe.fillStyle='#000000';probe.fillStyle=raw;const computed=probe.fillStyle;return computed && computed!=='#000000' ? computed : (raw==='noir'?'#000000':'#d6c2bd');}
const icon = (name) => ({arrow:'<path d="M4 12h16m-6-6 6 6-6 6"/>',bag:'<path d="M4 8h16l-1 13H5L4 8Z"/>',close:'<path d="M5 5l14 14M19 5 5 19"/>',plus:'<path d="M12 5v14M5 12h14"/>'}[name] || '');
function mark(name){return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="width:17px;height:17px">${icon(name)}</svg>`}
function brand(){return `<a class="admin-brand" href="${SITE_BASE}/"><img src="${SITE_BASE}/assets/logo-black.png" alt=""><span><strong>KHADIDJA</strong><em>BOUTIQUE</em></span></a>`}
function notice(message, error=false){const el=document.querySelector('#admin-feedback');if(!el)return;el.textContent=message;el.className='feedback'+(error?' error':'');el.hidden=false}

function renderLogin(message='') {
  root.innerHTML=`<div class="login-wrap"><div class="login-card">${brand()}<span class="eyebrow">ESPACE PRIVÉ</span><h1>Administration</h1><p>Connectez-vous avec le compte administrateur ou employé de la boutique.</p><form id="login-form"><label class="field">E-mail<input type="email" name="email" autocomplete="username" required></label><label class="field">Mot de passe<input type="password" name="password" autocomplete="current-password" required></label><button class="primary" type="submit">SE CONNECTER</button></form><div id="login-feedback" class="feedback error" ${message?'':'hidden'}>${esc(message)}</div><p><a href="${SITE_BASE}/profil/">← Retour à la boutique</a></p></div></div>`;
  root.querySelector('#login-form').addEventListener('submit', async event => {
    event.preventDefault();
    const button=event.currentTarget.querySelector('button');button.disabled=true;button.textContent='CONNEXION…';
    try { await KB.auth.signInWithEmailAndPassword(event.currentTarget.elements.email.value.trim(), event.currentTarget.elements.password.value); }
    catch(error){const el=root.querySelector('#login-feedback');el.hidden=false;el.textContent='Connexion impossible. Vérifiez l’e-mail et le mot de passe.';button.disabled=false;button.textContent='SE CONNECTER';console.error(error)}
  });
}

function shell() {
  const tabs=[['dashboard','Vue d’ensemble'],['orders','Commandes'],['products','Produits'],['profile','Profil & équipe']];
  root.innerHTML=`<header class="admin-header"><div class="admin-top">${brand()}<div class="admin-account"><span>${esc(state.user.email)} · ${state.role==='admin'?'Administrateur':'Employé'}</span><button id="logout">Déconnexion</button></div></div><nav class="admin-nav" aria-label="Administration">${tabs.map(([id,label])=>`<button type="button" data-tab="${id}" class="${state.tab===id?'active':''}">${label}</button>`).join('')}</nav></header><main class="admin-main" id="admin-main"></main>`;
  root.querySelector('#logout').addEventListener('click',()=>KB.auth.signOut());
  root.querySelectorAll('[data-tab]').forEach(button=>button.addEventListener('click',()=>{state.tab=button.dataset.tab;state.orderId=null;state.editor=null;history.replaceState(null,'',location.pathname);renderTab()}));
  renderTab();
}
function renderTab() {
  root.querySelectorAll('[data-tab]').forEach(button=>button.classList.toggle('active',button.dataset.tab===state.tab));
  const productTab=root.querySelector('[data-tab="products"]');
  if(productTab){const alerts=state.products.filter(p=>isOnline(p)&&KB_STOCK_ALERT(p)!=='ok').length;productTab.textContent=`Produits${alerts?` · ${alerts} alerte${alerts>1?'s':''}`:''}`;}
  const main=root.querySelector('#admin-main');
  if(state.tab==='order-detail'){const order=state.orders.find(item=>item.id===state.orderId);main.innerHTML=order?orderDetailView(order):`${title('SUIVI DES ACHATS','Commande introuvable','<button class="ghost" id="back-orders">← Toutes les commandes</button>')}<div class="empty">Cette commande n’existe plus ou n’est pas encore chargée.</div>`;bindTab();return}
  if(state.tab==='dashboard') main.innerHTML=dashboardView();
  if(state.tab==='orders') main.innerHTML=ordersView();
  if(state.tab==='products') main.innerHTML=productsView();
  if(state.tab==='profile') main.innerHTML=profileView();
  bindTab();
}
function title(kicker, heading, side='') {return `<div class="admin-title"><div><small>${kicker}</small><h1>${heading}</h1></div>${side}</div><div id="admin-feedback" class="feedback" hidden></div>`}
function dashboardView(){
  const count=status=>state.orders.filter(order=>order.status===status).length;
  const alerts=state.products.filter(p=>isOnline(p) && KB_STOCK_ALERT(p)!=='ok');
  return `${title('KHADIDJA BOUTIQUE','Vue d’ensemble')}<div class="panel-grid"><div class="metric"><span>Nouvelles commandes</span><strong>${count('nouvelle')}</strong></div><div class="metric"><span>À expédier</span><strong>${count('nouvelle')+count('injoignable')}</strong></div><div class="metric"><span>Expédiées</span><strong>${count('expediee')}</strong></div><div class="metric"><span>Produits en ligne</span><strong>${state.products.filter(isOnline).length}</strong></div><div class="metric ${alerts.length?'metric-alert':''}"><span>Alertes de stock</span><strong>${alerts.length}</strong></div></div><section class="card stock-alerts" style="margin-top:20px"><h2>Stocks à surveiller</h2>${alerts.length?`<div class="data-list">${alerts.map(p=>`<div class="stock-alert-row"><img src="${image(p.thumb||p.cover)}" alt=""><div><strong>${esc(p.name)}</strong><span>${stockLabel(p)}</span></div>${state.role==='admin'?`<button class="ghost" data-edit="${esc(p.id)}">Mettre à jour</button>`:''}</div>`).join('')}</div>`:'<p class="note">Aucune alerte de stock.</p>'}</section><div class="card" style="margin-top:20px"><h2>Dernières commandes</h2>${orderCards(state.orders.slice(0,5))}</div>`;
}
function ordersView(){
  return `${title('SUIVI DES ACHATS','Commandes',`<button class="ghost" id="refresh-orders">Actualiser</button>`)}<div class="toolbar" style="margin-bottom:20px"><select id="order-filter" aria-label="Filtrer par statut"><option value="all">Tous les statuts</option>${Object.entries(statuses).map(([key,value])=>`<option value="${key}">${value}</option>`).join('')}</select><input id="order-search" type="search" placeholder="Nom, téléphone, wilaya…" aria-label="Rechercher une commande"></div><div id="orders-list">${orderCards(state.orders)}</div>`;
}
function orderDetailView(order){
  const delivery=order.delivery||{},customer=order.customer||{};
  const items=(order.items||[]).map(item=>{return `<div class="order-line">${orderPhoto(item)}<div><strong>${esc(item.quantity)} × ${esc(item.name)}</strong><span>${esc(item.color)} · Taille ${esc(item.size)}</span></div><b>${money(item.unitPrice*item.quantity)}</b></div>`}).join('');
  const canShip=state.role==='admin'&&order.currency==='DZD'&&order.payment==='livraison'&&['nouvelle','injoignable'].includes(order.status);
  const bureauFields=delivery.method==='bureau'?`<div class="form-grid"><label class="field">Ville du bureau<select id="yalidine-city" required disabled><option value="">Chargement des villes…</option></select></label><label class="field">Bureau Yalidine<select id="yalidine-center" required disabled><option value="">Choisir une ville</option></select></label></div><p class="note" id="yalidine-centers-feedback" aria-live="polite">Chargement des bureaux Yalidine…</p>`:'';
  const yalidine=order.yalidine?.tracking?`<div class="yalidine-panel"><strong>Expédition Yalidine</strong><p>Numéro de suivi : <strong dir="ltr">${esc(order.yalidine.tracking)}</strong></p></div>`:canShip?`<div class="yalidine-panel"><strong>Créer un envoi Yalidine</strong><p class="note">Les coordonnées, les articles et le montant sont repris de cette commande.</p><form id="yalidine-form">${bureauFields}${delivery.method!=="bureau"?'<label class="field">Commune Yalidine<select id="yalidine-commune" required disabled><option value="">Chargement des communes…</option></select></label><p class="note" id="yalidine-commune-feedback" aria-live="polite"></p>':""}<button class="primary" type="submit">ENVOYER À YALIDINE</button></form></div>`:'';
  return `${title('SUIVI DES ACHATS',`Commande #${esc(order.id.slice(0,8))}`,`<div class="actions"><button class="ghost" id="back-orders">← Toutes les commandes</button>${deleteOrderButton(order)}</div>`)}<article class="order-card order-detail-page"><div class="order-head"><div><span class="order-meta">${esc(when(order.createdAt))}</span><h3>${esc(customer.name||'Client')}</h3><p class="order-meta">${esc(customer.phone||'')} · ${esc(delivery.wilaya||'')}</p></div><span class="status ${esc(order.status)}">${statuses[order.status]||esc(order.status)}</span></div><div class="order-columns"><div><strong>Articles</strong><div class="order-lines">${items}</div><p>Sous-total : ${money(order.subtotal)}<br>Livraison : ${money(order.shippingFee)}<br><strong>Total : ${money(order.total)}</strong></p></div><div><strong>Livraison ${delivery.method==='bureau'?'en bureau':'à domicile'}</strong><p>${esc(delivery.wilayaCode||'')} ${esc(delivery.wilaya||'')} · ${esc(delivery.commune||'')}<br>${esc(delivery.method==='bureau'?delivery.office||'':delivery.address||'')}</p>${order.notes?`<p>Note : ${esc(order.notes)}</p>`:''}${yalidine}</div></div><form class="order-edit card" data-order-edit="${esc(order.id)}"><h4>Modifier les informations</h4><div class="form-grid"><label class="field">Nom<input name="name" value="${esc(customer.name)}" required></label><label class="field">Téléphone<input name="phone" value="${esc(customer.phone)}" required dir="ltr"></label><label class="field">Wilaya<input name="wilaya" value="${esc(delivery.wilaya)}" required></label><label class="field">Commune<input name="commune" value="${esc(delivery.commune)}" required></label><label class="field full">Adresse<input name="address" value="${esc(delivery.address||delivery.office||'')}"></label><label class="field full">Notes<textarea name="notes" rows="2">${esc(order.notes||'')}</textarea></label></div><div class="order-foot"><label class="field">Statut <select data-order-status="${esc(order.id)}">${Object.entries(statuses).map(([key,value])=>`<option value="${key}" ${order.status===key?'selected':''}>${value}</option>`).join('')}</select></label><button class="primary" type="submit">ENREGISTRER LES MODIFICATIONS</button></div></form></article>`;
}
function orderPhoto(item){
  const product=state.products.find(p=>p.id===item?.productId||p.url===`/produit/${item?.productId}/`);
  const legacy={'robe-de-soiree-nude-strass':'/assets/robe-nude-face.jpg','robe-longue-plissee-bleu-gris-perles':'/assets/robe-bleu-face.jpg'};
  const src=image(item?.image||product?.cover||legacy[item?.productId]||'');
  return src?`<img class="order-photo" src="${esc(src)}" alt="${esc(item?.name||'Produit')}" loading="lazy">`:`<span class="order-photo order-photo-empty" aria-label="Photo indisponible">${mark('bag')}</span>`;
}
function deleteOrderButton(order){return state.role==='admin'?`<button type="button" class="danger order-delete" data-order-delete="${esc(order.id)}" aria-label="Supprimer la commande #${esc(order.id.slice(0,8))}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" width="17" height="17" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/></svg><span>Supprimer</span></button>`:''}
function orderCards(orders){return orders.length?orders.map(order=>{
  const delivery=order.delivery||{},customer=order.customer||{};
  const items=order.items||[],quantity=items.reduce((sum,item)=>sum+Number(item.quantity||0),0);
  return `<article class="order-card order-list-row" data-status="${esc(order.status)}" data-search="${esc(`${customer.name} ${customer.phone} ${delivery.wilaya}`.toLowerCase())}"><button type="button" class="order-summary" data-order-page="${esc(order.id)}"><span class="order-preview">${orderPhoto(items[0])}${items.length>1?`<small>+${items.length-1}</small>`:''}</span><span class="order-summary-info"><small>${esc(when(order.createdAt))} · #${esc(order.id.slice(0,8))}</small><strong>${esc(customer.name||'Client')}</strong><em>${esc(customer.phone||'')} · ${esc(delivery.wilaya||'')}</em><em>${quantity} article${quantity>1?'s':''} · ${esc(items[0]?.name||'')}</em></span><span class="order-summary-total">${money(order.total)}</span><span class="status ${esc(order.status)}">${statuses[order.status]||esc(order.status)}</span><span class="order-chevron">→</span></button>${deleteOrderButton(order)}</article>`;
}).join(''):'<div class="empty">Aucune commande.</div>'}function productsView(){
  if(state.editor)return productEditorView();
  const archivedCount=state.products.filter(isArchived).length,showArchived=state.productView==='archived'&&archivedCount>0;
  const list=state.products.filter(p=>isArchived(p)===showArchived);
  const cards=list.map(p=>{
    const badge=isArchived(p)?'<span class="status archived">Archivé</span>':`<span class="status ${p.active===false?'annulee':'livree'}">${p.active===false?'Masqué':'En ligne'}</span>`;
    const actions=isArchived(p)?`<button class="ghost" data-unarchive="${esc(p.id)}">Désarchiver</button><button class="danger" data-delete="${esc(p.id)}">Supprimer</button>`:`<button class="ghost" data-edit="${esc(p.id)}">Modifier</button><button class="ghost" data-archive="${esc(p.id)}">Archiver</button><button class="danger" data-delete="${esc(p.id)}">Supprimer</button>`;
    return `<article class="data-row ${isArchived(p)?'is-archived':''}"><img src="${image(p.thumb||p.cover)}" alt="" loading="lazy" decoding="async"><div class="grow"><h3>${esc(p.name)}</h3><p>${esc(KB_CATEGORY(p.category).label)} · ${esc(p.color)} · ${money(p.price)} · Tailles ${esc((p.sizes||[]).join(', '))}</p><div class="product-badges">${badge}<span class="status stock-${KB_STOCK_ALERT(p)}">${stockLabel(p)}</span></div></div>${state.role==='admin'?`<div class="actions">${actions}</div>`:''}</article>`;
  }).join('');
  const switcher=archivedCount?`<div class="product-switch" role="tablist" aria-label="Produits"><button type="button" role="tab" data-product-view="current" aria-selected="${!showArchived}">Catalogue (${state.products.length-archivedCount})</button><button type="button" role="tab" data-product-view="archived" aria-selected="${showArchived}">Archives (${archivedCount})</button></div>`:'';
  const empty=showArchived?'Aucun produit archivé.':'Aucun produit. Ajoutez votre premier article.';
  const help=showArchived?'<p class="note archive-note">Les produits archivés n’apparaissent plus sur le site. Leurs photos et les commandes passées sont conservées ; désarchivez-les pour les remettre en vente.</p>':'';
  return `${title('CATALOGUE','Produits',state.role==='admin'?'<button class="primary" id="new-product">+ AJOUTER UN PRODUIT</button>':'')}${switcher}${help}<div class="data-list">${cards||`<div class="empty">${empty}</div>`}</div>`;
}
function productEditorView(){
  const p=state.editor==='new'?{}:state.products.find(item=>item.id===state.editor)||{};
  return `${title('CATALOGUE',state.editor==='new'?'Ajouter un produit':'Modifier le produit')}<form id="product-form" class="card"><div class="catalog-meta-card"><h2>Catégorie et disponibilité</h2><div class="form-grid">
  <label class="field">Catégorie *<select name="category" required>${KB_CATEGORIES.map(category=>`<option value="${category.id}" ${KB_CATEGORY(p.category).id===category.id?'selected':''}>${esc(category.label)}</option>`).join('')}</select></label>
  <label class="field">Stock disponible *<input type="number" name="stock" required min="0" max="999999" step="1" inputmode="numeric" value="${esc(KB_STOCK(p)??'')}"></label>
  <p class="field full stock-editor-note">Alerte dans l’administration à 5 articles ou moins. Renseignez le stock des produits existants et mettez-le à jour après chaque commande.</p></div></div><div class="form-grid">
  <label class="field">Nom du produit *<input name="name" required maxlength="120" value="${esc(p.name)}"></label>
  <label class="field">Nom court<input name="short" maxlength="80" value="${esc(p.short)}"></label>
  <label class="field full">Description *<textarea name="description" required maxlength="2000">${esc(p.description)}</textarea></label>
  <label class="field full">Détails du tissu et de la coupe<textarea name="details" maxlength="1000">${esc(p.details)}</textarea></label>
  <label class="field">Couleur *<input name="color" required maxlength="60" placeholder="Ex. bleu turquoise" value="${esc(p.color)}"></label>
  <label class="field">Pastille automatique<input type="color" name="swatch" value="${esc(p.swatch||colorToHex(p.color)||'#d6c2bd')}" title="La couleur se met à jour depuis le nom"></label>
  <label class="field">Prix en DA *<input type="number" name="price" required min="0" step="1" value="${esc(p.price??'')}"></label>
  <label class="field">Visibilité<select name="active"><option value="true" ${p.active!==false?'selected':''}>En ligne</option><option value="false" ${p.active===false?'selected':''}>Masqué</option></select></label>
  <div class="field full">Tailles disponibles *<div class="sizes">${sizesAvailable.map(size=>`<label title="${size==='TU'?'Taille unique':size}"><input type="checkbox" name="sizes" value="${size}" ${(p.sizes||[]).includes(size)?'checked':''}>${size}</label>`).join('')}</div><p class="note">TU = taille unique pour les accessoires ou les sacs.</p></div>
  <div class="field full">Photos du produit<p class="note">Choisissez plusieurs photos sur téléphone ou ordinateur. Elles sont optimisées puis envoyées directement dans la base Firebase.</p><input type="file" id="product-files" name="photos" accept="image/*" multiple><div id="selected-files" class="photo-list"></div><div id="existing-photos" class="photo-list">${state.editorImages.map(photo=>`<div class="photo" data-photo="${esc(photo.id)}"><img src="${image(photo.data)}" alt="Photo produit"><button type="button" data-remove-photo="${esc(photo.id)}" aria-label="Retirer cette photo">×</button></div>`).join('')}</div></div>
  </div><div class="form-actions"><button class="primary" type="submit">ENREGISTRER LE PRODUIT</button><button class="ghost" type="button" id="cancel-product">Annuler</button></div></form>`;
}
function profileView(){
  return `${title('MON ESPACE','Profil & équipe')}<div class="profile-layout"><section class="card"><h2>Mon compte</h2><p><strong>${esc(state.user.email)}</strong></p><p>Rôle : ${state.role==='admin'?'Administrateur':'Employé'}</p><p class="note">La connexion utilise Firebase Authentication. Aucune validation par e-mail n’est nécessaire pour les comptes créés ici.</p></section>${state.role==='admin'?`<section class="card"><h2>Créer un accès</h2><form id="staff-form" class="form-grid"><label class="field full">E-mail *<input type="email" name="email" required autocomplete="off"></label><label class="field full">Mot de passe initial *<input type="text" name="password" minlength="12" required autocomplete="off" placeholder="12 caractères minimum"></label><label class="field full">Rôle<select name="role"><option value="employee">Employé</option><option value="admin">Administrateur</option></select></label><button class="primary" type="submit">CRÉER LE COMPTE</button></form><p class="note">Transmettez le mot de passe initial à la personne concernée par un canal privé.</p></section>`:''}</div>${state.role==='admin'?`<section class="card" style="margin-top:18px"><h2>Accès de l’équipe</h2><div class="data-list">${state.staff.map(member=>`<div class="data-row"><div class="grow"><h3>${esc(member.email)}</h3><span class="staff-tag">${member.role==='admin'?'Administrateur':'Employé'}</span></div>${member.id!==state.user.uid?`<button class="danger" data-revoke="${esc(member.id)}">Retirer l’accès</button>`:''}</div>`).join('')}</div></section>`:''}`;
}

async function saveOrderEdit(event){
  event.preventDefault(); const form=event.currentTarget, id=form.dataset.orderEdit, order=state.orders.find(item=>item.id===id); if(!order)return;
  const button=form.querySelector('button[type="submit"]'); button.disabled=true;
  try { const bureau=order.delivery?.method==='bureau'; await KB.db.collection('orders').doc(id).update({customer:{...(order.customer||{}),name:form.elements.name.value.trim(),phone:form.elements.phone.value.trim()},delivery:{...(order.delivery||{}),wilaya:form.elements.wilaya.value.trim(),commune:form.elements.commune.value.trim(),communeId:null,address:bureau?'':form.elements.address.value.trim(),office:bureau?form.elements.address.value.trim():''},notes:form.elements.notes.value.trim(),updatedAt:KB.serverTime()}); notice('Commande modifiée.'); }
  catch(error){ notice(`Commande non modifiée : ${error.message}`,true); }
  finally{button.disabled=false;}
}
async function initYalidineCommune(){
  const form=root.querySelector('#yalidine-form'),select=form?.querySelector('#yalidine-commune');
  if(!select)return;
  const feedback=form.querySelector('#yalidine-commune-feedback');
  const order=state.orders.find(o=>o.id===state.orderId);
  try{
    const list=await KB.yalidine.communes(Number(order.delivery?.wilayaCode));
    if(!form.isConnected)return;
    select.replaceChildren(new Option('Choisir la commune exacte',''));
    list.forEach(c=>select.add(new Option(c.name,String(c.id))));select.disabled=false;
    const normalized=value=>String(value||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9؀-ۿ]/g,'');
    const saved=list.find(c=>order.delivery.communeId?c.id===Number(order.delivery.communeId):normalized(c.name)===normalized(order.delivery.commune));
    if(saved)select.value=String(saved.id);
    feedback.textContent=saved?'Commune reconnue par Yalidine.':'Choisissez la commune exacte : '+(order.delivery.commune||'non renseignée')+' n’est pas un nom officiel reconnu.';
  }catch(error){feedback.textContent=error.message;}
}
async function initYalidineForm(){
  const form=root.querySelector('#yalidine-form'),city=form?.querySelector('#yalidine-city'),center=form?.querySelector('#yalidine-center');
  if(!city||!center)return;
  const feedback=form.querySelector('#yalidine-centers-feedback');
  const order=state.orders.find(item=>item.id===state.orderId);
  try{
    const all=await loadYalidineCenters();
    if(root.querySelector('#yalidine-form')!==form)return;
    const matches=all.filter(item=>item.wilayaId===Number(order.delivery?.wilayaCode));
    const cities=[...new Map(matches.map(item=>[item.communeId,{id:item.communeId,name:item.commune}])).values()].sort((a,b)=>a.name.localeCompare(b.name,'fr'));
    city.replaceChildren(new Option('Choisir une ville',''));
    cities.forEach(item=>city.add(new Option(item.name,String(item.id))));
    city.disabled=!cities.length;
    function updateCenters(){
      const offices=matches.filter(item=>item.communeId===Number(city.value));
      center.replaceChildren(new Option('Choisir un bureau',''));
      offices.forEach(item=>center.add(new Option(`${item.name} — ${item.address}`,String(item.id))));
      center.disabled=!offices.length;
      feedback.textContent=offices.length?`${offices.length} bureau${offices.length>1?'x':''} disponible${offices.length>1?'s':''}.`:'Choisissez une ville pour voir ses bureaux.';
    }
    city.addEventListener('change',updateCenters);
    const saved=matches.find(item=>item.id===Number(order.delivery?.stopdeskId));
    if(saved){city.value=String(saved.communeId);updateCenters();center.value=String(saved.id)}
    else feedback.textContent=cities.length?'Choisissez la ville puis le bureau de retrait.':'Aucun bureau disponible pour cette wilaya.';
  }catch(error){feedback.textContent=error.message||'Bureaux Yalidine indisponibles.'}
}
async function sendYalidine(event, validateOnly=false){
  event.preventDefault();
  const form=root.querySelector('#yalidine-form'),orderId=state.orderId;
  if(yalidineBusy||deletingOrder||!form||state.role!=='admin')return;
  if(!form.reportValidity())return;
  yalidineBusy=true;
  form.querySelectorAll('button').forEach(b=>b.disabled=true);
  form.querySelector('[type="submit"]').textContent=validateOnly?'VÉRIFICATION…':'ENVOI EN COURS…';
  let feedback='',failed=false;
  try{
    const order=state.orders.find(o=>o.id===orderId);let delivery={...order.delivery};
    if(delivery.method==='bureau'){
      const centers=await loadYalidineCenters();
      const chosen=centers.find(c=>c.id===Number(form.querySelector('#yalidine-center').value)&&c.wilayaId===Number(delivery.wilayaCode));
      if(!chosen)throw new Error('Choisissez une ville et un bureau Yalidine.');
      delivery={...delivery,commune:chosen.commune,communeId:chosen.communeId,office:chosen.name,stopdeskId:chosen.id,address:''};
    }else{
      const communes=await KB.yalidine.communes(Number(delivery.wilayaCode));
      const chosen=communes.find(c=>c.id===Number(form.querySelector('#yalidine-commune').value));
      if(!chosen)throw new Error('Choisissez la commune exacte.');
      delivery={...delivery,commune:chosen.name,communeId:chosen.id,wilaya:chosen.wilaya};
    }
    await KB.db.collection('orders').doc(orderId).update({delivery,updatedAt:KB.serverTime()});
    const result=await KB.yalidine.request('shipment',{idToken:await KB.auth.currentUser.getIdToken(),orderId,action:validateOnly?'validate':'create'},true);
    if(validateOnly){
      if(!result.validated)throw new Error('La vérification n’a pas été confirmée.');
      feedback='Informations vérifiées : '+result.commune+', '+result.wilaya+'. Aucun colis créé lors de cette vérification.';
    }else{
      if(!result.tracking)throw new Error('Aucun numéro de suivi confirmé.');
      await KB.db.collection('orders').doc(orderId).update({status:'expediee',yalidine:{tracking:String(result.tracking),sentAt:KB.serverTime()},updatedAt:KB.serverTime()});
      feedback='Envoi Yalidine créé · '+result.tracking+'.';
    }
  }catch(error){feedback=error.message||'Envoi impossible.';failed=true;}
  finally{yalidineBusy=false;renderTab();notice(feedback,failed);}
}
function bindTab(){
  root.querySelectorAll('[data-order-delete]').forEach(button=>button.addEventListener('click',()=>deleteOrder(button.dataset.orderDelete)));
  root.querySelectorAll('[data-order-page]').forEach(button=>button.addEventListener('click',()=>{state.orderId=button.dataset.orderPage;state.tab='order-detail';history.pushState(null,'',`${location.pathname}?order=${encodeURIComponent(state.orderId)}`);renderTab()}));
  root.querySelector('#back-orders')?.addEventListener('click',()=>{state.orderId=null;state.tab='orders';history.replaceState(null,'',location.pathname);renderTab()});
  root.querySelectorAll('[data-order-edit]').forEach(form=>form.addEventListener('submit',saveOrderEdit));
  root.querySelectorAll('[data-order-open]').forEach(link=>link.addEventListener('click',event=>{event.preventDefault();state.orderId=link.dataset.orderOpen;state.tab='order-detail';history.pushState(null,'',`${location.pathname}?order=${encodeURIComponent(state.orderId)}`);renderTab()}));
  root.querySelector('#yalidine-form')?.addEventListener('submit',sendYalidine);
  initYalidineCommune();
  initYalidineForm();
  root.querySelector('#refresh-orders')?.addEventListener('click',()=>loadOrders());
  const filter=root.querySelector('#order-filter'),search=root.querySelector('#order-search');
  [filter,search].filter(Boolean).forEach(el=>el.addEventListener('input',()=>{root.querySelectorAll('.order-card').forEach(card=>{card.hidden=(filter.value!=='all'&&card.dataset.status!==filter.value)||(search.value&& !card.dataset.search.includes(search.value.toLowerCase()))})}));
  root.querySelectorAll('[data-order-status]').forEach(select=>select.addEventListener('change',async()=>{const old=state.orders.find(o=>o.id===select.dataset.orderStatus)?.status;select.disabled=true;try{await KB.db.collection('orders').doc(select.dataset.orderStatus).update({status:select.value,updatedAt:KB.serverTime()})}catch(error){select.value=old;notice(`Statut non enregistré : ${error.message}`,true)}finally{select.disabled=false}}));
  root.querySelector('#new-product')?.addEventListener('click',()=>{state.editor='new';state.editorImages=[];renderTab()});
  root.querySelectorAll('[data-edit]').forEach(button=>button.addEventListener('click',async()=>{state.editor=button.dataset.edit;const docs=await KB.db.collection('productImages').where('productId','==',state.editor).get();state.editorImages=docs.docs.map(doc=>({id:doc.id,...doc.data()})).sort((a,b)=>a.position-b.position);renderTab()}));
  root.querySelectorAll('[data-delete]').forEach(button=>button.addEventListener('click',()=>deleteProduct(button.dataset.delete)));
  root.querySelectorAll('[data-archive]').forEach(button=>button.addEventListener('click',()=>setArchived(button.dataset.archive,true,button)));
  root.querySelectorAll('[data-unarchive]').forEach(button=>button.addEventListener('click',()=>setArchived(button.dataset.unarchive,false,button)));
  root.querySelectorAll('[data-product-view]').forEach(button=>button.addEventListener('click',()=>{state.productView=button.dataset.productView;renderTab()}));
  root.querySelector('#cancel-product')?.addEventListener('click',()=>{state.editor=null;state.editorImages=[];renderTab()});
  root.querySelectorAll('[data-remove-photo]').forEach(button=>button.addEventListener('click',()=>{button.closest('.photo').remove();state.editorImages=state.editorImages.filter(photo=>photo.id!==button.dataset.removePhoto)}));
const colorInput=root.querySelector('[name="color"]'),swatchInput=root.querySelector('[name="swatch"]');
  colorInput?.addEventListener('input',()=>{swatchInput.value=colorToHex(colorInput.value)});
  colorInput?.addEventListener('change',()=>{swatchInput.value=colorToHex(colorInput.value)});
  root.querySelector('#product-files')?.addEventListener('change',event=>{const list=root.querySelector('#selected-files');list.innerHTML=[...event.target.files].map(file=>{const src=URL.createObjectURL(file);return `<div class="photo"><img src="${src}" alt="${esc(file.name)}"><span class="staff-tag">${esc(file.name)}</span></div>`}).join('')});
  root.querySelector('#product-form')?.addEventListener('submit',saveProduct);
  root.querySelector('#staff-form')?.addEventListener('submit',createStaff);
  root.querySelectorAll('[data-revoke]').forEach(button=>button.addEventListener('click',()=>revokeStaff(button.dataset.revoke)));
}

async function loadProducts(){const docs=await KB.db.collection('products').get();state.products=docs.docs.map(doc=>({id:doc.id,...doc.data()})).sort((a,b)=>(a.name||'').localeCompare(b.name||'','fr'));if(state.tab==='products'||state.tab==='dashboard')renderTab()}
async function loadStaff(){if(state.role!=='admin')return;const docs=await KB.db.collection('staff').get();state.staff=docs.docs.map(doc=>({id:doc.id,...doc.data()}));if(state.tab==='profile')renderTab()}
function loadOrders(){if(state.stopOrders)state.stopOrders();state.stopOrders=KB.db.collection('orders').orderBy('createdAt','desc').limit(200).onSnapshot(snapshot=>{state.orders=snapshot.docs.map(doc=>({id:doc.id,...doc.data()}));const queryOrder=new URLSearchParams(location.search).get('order');if(queryOrder){state.orderId=queryOrder;state.tab='order-detail'}if(!yalidineBusy&&!deletingOrder&&['orders','dashboard','order-detail'].includes(state.tab))renderTab()},error=>{console.error(error);notice('Les commandes ne peuvent pas être chargées. Vérifiez les règles Firebase.',true)})}

async function readPhoto(file){
  if(!file.type.startsWith('image/'))throw new Error(`${file.name} n’est pas une image.`);
  const url=URL.createObjectURL(file);
  try{
    const photo=await new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(new Error(`Image illisible : ${file.name}`));img.src=url});
    let width=Math.min(1400,photo.naturalWidth),quality=.82;
    for(let attempt=0;attempt<6;attempt++){
      const height=Math.round(photo.naturalHeight*width/photo.naturalWidth);
      const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
      canvas.getContext('2d').drawImage(photo,0,0,width,height);
      const data=canvas.toDataURL('image/webp',quality);
      if(data.length<430000)return data;
      width=Math.round(width*.78);quality=Math.max(.52,quality-.08);
    }
    throw new Error(`La photo ${file.name} reste trop volumineuse. Essayez une autre image.`);
  }finally{URL.revokeObjectURL(url)}
}

async function saveProduct(event){
  event.preventDefault();
  const form=event.currentTarget,button=form.querySelector('[type="submit"]');
  const selected=[...form.querySelectorAll('[name="sizes"]:checked')].map(input=>input.value);
  if(!selected.length){notice('Sélectionnez au moins une taille.',true);return}
  const stock=Number(form.elements.stock.value);
  if(!Number.isSafeInteger(stock)||stock<0||stock>999999){notice('Indiquez une quantité de stock valide.',true);return}
  const category=KB_CATEGORIES.find(item=>item.id===form.elements.category.value);
  if(!category){notice('Choisissez une catégorie.',true);return}
  button.disabled=true;button.textContent='ENREGISTREMENT…';
  try{
    const files=[...form.querySelector('#product-files').files];
    if(!state.editorImages.length&&!files.length)throw new Error('Ajoutez au moins une photo.');
    const newPhotos=await Promise.all(files.map(readPhoto));
    const id=state.editor==='new'?KB.db.collection('products').doc().id:state.editor;
    const existing=state.products.find(p=>p.id===id);
    const allPhotos=[...state.editorImages.map(p=>p.data),...newPhotos];
    const thumb=existing?.thumb&&existing.cover===allPhotos[0]?existing.thumb:await makeThumb(allPhotos[0]);
    const data={
      name:form.elements.name.value.trim(),short:form.elements.short.value.trim()||form.elements.name.value.trim(),
      description:form.elements.description.value.trim(),details:form.elements.details.value.trim(),color:form.elements.color.value.trim(),
      swatch:form.elements.swatch.value,sizes:selected,price:Number(form.elements.price.value),category:category.id,stock,cover:allPhotos[0],thumb,archived:isArchived(existing),
      url:existing?.url||`/produit/?id=${encodeURIComponent(id)}`,active:form.elements.active.value==='true',
      createdAt:existing?.createdAt||KB.serverTime(),updatedAt:KB.serverTime()
    };
    await KB.db.collection('products').doc(id).set(data);
    const original=state.editor==='new'?[]:(await KB.db.collection('productImages').where('productId','==',id).get()).docs;
    const keptIds=new Set(state.editorImages.map(p=>p.id));
    for(const doc of original)if(!keptIds.has(doc.id))await doc.ref.delete();
    for(let i=0;i<state.editorImages.length;i++)await KB.db.collection('productImages').doc(state.editorImages[i].id).update({position:i});
    for(let i=0;i<newPhotos.length;i++)await KB.db.collection('productImages').add({productId:id,data:newPhotos[i],position:state.editorImages.length+i,createdAt:KB.serverTime()});
    state.editor=null;state.editorImages=[];
    await loadProducts();
    notice('Produit enregistré et visible dans la boutique.');
  }catch(error){console.error(error);notice(error.message||'Enregistrement impossible.',true);button.disabled=false;button.textContent='ENREGISTRER LE PRODUIT'}
}
function confirmOrderDeletion(order){
  return new Promise(resolve=>{
    const previouslyFocused=document.activeElement,layer=document.createElement('div');
    layer.className='delete-confirm-backdrop';
    layer.innerHTML=`<section class="delete-confirm" role="alertdialog" aria-modal="true" aria-labelledby="delete-confirm-title" aria-describedby="delete-confirm-description"><span class="eyebrow">COMMANDE #${esc(order.id.slice(0,8))}</span><h2 id="delete-confirm-title">Supprimer cette commande ?</h2><p id="delete-confirm-description">La commande de <strong>${esc(order.customer?.name||'ce client')}</strong>, d’un montant de <strong>${money(order.total)}</strong>, sera supprimée définitivement de la boutique.${order.yalidine?.tracking?' Le colis Yalidine reste actif : cette suppression ne l’annule pas.':''}</p><div class="form-actions"><button type="button" class="ghost" data-delete-cancel>Annuler</button><button type="button" class="primary delete-confirm-submit" data-delete-confirm>SUPPRIMER LA COMMANDE</button></div></section>`;
    const previousOverflow=document.body.style.overflow;
    document.body.appendChild(layer);root.inert=true;document.body.style.overflow='hidden';
    const finish=value=>{layer.remove();root.inert=false;document.body.style.overflow=previousOverflow;if(previouslyFocused?.isConnected)previouslyFocused.focus();resolve(value)};
    layer.querySelector('[data-delete-cancel]').addEventListener('click',()=>finish(false));
    layer.querySelector('[data-delete-confirm]').addEventListener('click',()=>finish(true));
    layer.addEventListener('click',event=>{if(event.target===layer)finish(false)});
    layer.addEventListener('keydown',event=>{
      if(event.key==='Escape'){event.preventDefault();finish(false)}
      if(event.key==='Tab'){event.preventDefault();const buttons=[...layer.querySelectorAll('button')];const index=buttons.indexOf(document.activeElement);buttons[(index+(event.shiftKey?-1:1)+buttons.length)%buttons.length].focus()}
    });
    layer.querySelector('[data-delete-cancel]').focus();
  });
}
async function deleteOrder(id){
  if(state.role!=='admin'||deletingOrder||yalidineBusy)return;
  const order=state.orders.find(item=>item.id===id);if(!order)return;
  deletingOrder=id;
  if(!await confirmOrderDeletion(order)||state.role!=='admin'){deletingOrder=null;return;}
  root.querySelectorAll('[data-order-delete],#yalidine-form button').forEach(button=>button.disabled=true);
  try{
    await KB.db.collection('orders').doc(id).delete();
    state.orders=state.orders.filter(item=>item.id!==id);
    if(state.orderId===id){state.orderId=null;state.tab='orders';history.replaceState(null,'',location.pathname);}
    renderTab();notice('Commande supprimée.');
  }catch(error){notice('Suppression impossible : '+error.message,true);}
  finally{deletingOrder=null;root.querySelectorAll('[data-order-delete],#yalidine-form button').forEach(button=>button.disabled=false);}
}
async function setArchived(id,archived,button){
  const product=state.products.find(p=>p.id===id);if(!product||state.role!=='admin')return;
  if(archived&&!confirm(`Archiver « ${product.name} » ?\n\nIl disparaîtra du site, mais restera dans les archives avec ses photos. Vous pourrez le désarchiver à tout moment.`))return;
  if(button)button.disabled=true;
  try{
    await KB.db.collection('products').doc(id).update({archived,archivedAt:archived?KB.serverTime():null,updatedAt:KB.serverTime()});
    Object.assign(product,{archived});
    if(!state.products.some(isArchived))state.productView='current';
    renderTab();
    notice(archived?`« ${product.name} » est archivé et n’apparaît plus sur le site.`:`« ${product.name} » est de nouveau dans le catalogue${product.active===false?' (toujours masqué)':''}.`);
  }catch(error){console.error(error);notice(`Action impossible : ${error.message}`,true);if(button)button.disabled=false}
}

// Light preview photos (about 15 KB) let the storefront show product grids without downloading full-size photos.
async function makeThumb(src){
  if(!/^data:image\//.test(src||''))return null;
  const photo=await new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(new Error('Photo illisible.'));img.src=src});
  const width=Math.min(360,photo.naturalWidth),height=Math.round(photo.naturalHeight*width/photo.naturalWidth);
  const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
  canvas.getContext('2d').drawImage(photo,0,0,width,height);
  return canvas.toDataURL('image/webp',.7);
}
async function backfillThumbs(){
  if(state.role!=='admin')return;
  for(const product of state.products.filter(p=>!p.thumb&&/^data:image\//.test(p.cover||''))){
    try{const thumb=await makeThumb(product.cover);if(!thumb)continue;await KB.db.collection('products').doc(product.id).update({thumb});product.thumb=thumb}
    catch(error){console.warn('Aperçu non créé pour',product.id,error)}
  }
}

async function deleteProduct(id){
  const product=state.products.find(p=>p.id===id);if(!product||!confirm(`Supprimer « ${product.name} » et ses photos ?`))return;
  try{const docs=await KB.db.collection('productImages').where('productId','==',id).get();for(const doc of docs.docs)await doc.ref.delete();await KB.db.collection('products').doc(id).delete();await loadProducts();notice('Produit supprimé. Les commandes existantes conservent leurs détails.')}catch(error){notice(error.message,true)}
}
async function createStaff(event){
  event.preventDefault();const form=event.currentTarget,button=form.querySelector('button');button.disabled=true;button.textContent='CRÉATION…';
  const email=form.elements.email.value.trim().toLowerCase(),password=form.elements.password.value,role=form.elements.role.value;
  let secondary=null,created=null;
  try{
    secondary=firebase.initializeApp(KB_FIREBASE_CONFIG,`staff-${Date.now()}`);
    const auth=firebase.auth(secondary);
    created=(await auth.createUserWithEmailAndPassword(email,password)).user;
    await KB.db.collection('staff').doc(created.uid).set({email,role,createdAt:KB.serverTime()});
    await auth.signOut();await secondary.delete();secondary=null;
    form.reset();await loadStaff();notice(`Compte ${role==='admin'?'administrateur':'employé'} créé pour ${email}. Aucun e-mail de validation n’est demandé.`);
  }catch(error){console.error(error);if(created)try{await created.delete()}catch{};if(secondary)try{await secondary.delete()}catch{};notice(`Compte non créé : ${error.message}`,true)}finally{button.disabled=false;button.textContent='CRÉER LE COMPTE'}
}
async function revokeStaff(uid){if(!confirm('Retirer l’accès de ce compte à l’administration ?'))return;try{await KB.db.collection('staff').doc(uid).delete();await loadStaff();notice('Accès retiré.')}catch(error){notice(error.message,true)}}

async function seedCatalog(){
  const settings=KB.db.collection('settings').doc('catalog');
  if((await settings.get()).data()?.ready)return;
  const initial=[
    {id:'robe-de-soiree-nude-strass',name:'Robe de soirée nude en mousseline à strass',short:'Robe nude à strass',description:'Robe de soirée élégante en mousseline de soie rose nude, ornée de strass. Sa coupe ajustée à la taille s’évase avec grâce sur la longueur. Une étole légère complète la silhouette.',details:'Mousseline de soie, strass, coupe ajustée et évasée.',color:'Nude',swatch:'#eadbd7',sizes:['46','48','50'],price:23900,url:'/produit/robe-de-soiree-nude-strass/',files:['robe-nude-face.jpg','robe-nude-detail.jpg','robe-nude-dos.jpg']},
    {id:'robe-longue-plissee-bleu-gris-perles',name:'Robe longue plissée bleu gris à perles',short:'Robe plissée bleu gris',description:'Robe longue chic grande taille en tissu maille élastique bleu gris. Son drapé plissé dessine une silhouette fluide et ses perles soulignent le haut de la robe.',details:'Tissu maille élastique, plis et perles décoratives.',color:'Bleu gris',swatch:'#7289a1',sizes:['46','48','50'],price:23900,url:'/produit/robe-longue-plissee-bleu-gris-perles/',files:['robe-bleu-face.jpg','robe-bleu-pose.jpg']}
  ];
  for(const product of initial){
    const photos=[];
    for(const filename of product.files){const response=await fetch(`${SITE_BASE}/assets/${filename}`);if(!response.ok)throw new Error(`Photo initiale introuvable : ${filename}`);photos.push(await readPhoto(new File([await response.blob()],filename,{type:'image/jpeg'})))}
    const {id,files,...data}=product;
    await KB.db.collection('products').doc(id).set({...data,cover:photos[0],active:true,createdAt:KB.serverTime(),updatedAt:KB.serverTime()});
    for(let i=0;i<photos.length;i++)await KB.db.collection('productImages').doc(`${id}-${i}`).set({productId:id,data:photos[i],position:i,createdAt:KB.serverTime()});
  }
  await settings.set({ready:true,updatedAt:KB.serverTime()});
}

KB.auth.onAuthStateChanged(async user=>{
  if(state.stopOrders){state.stopOrders();state.stopOrders=null}
  if(!user||user.isAnonymous){state.user=null;state.role=null;renderLogin();return}
  root.innerHTML='<div class="boot">Vérification de votre accès…</div>';
  try{
    const doc=await KB.db.collection('staff').doc(user.uid).get();
    if(!doc.exists||!['admin','employee'].includes(doc.data().role)){await KB.auth.signOut();renderLogin('Ce compte ne possède pas d’accès à l’administration.');return}
    state.user=user;state.role=doc.data().role;
    if(state.role==='admin')await seedCatalog();
    const products=await KB.db.collection('products').get();state.products=products.docs.map(doc=>({id:doc.id,...doc.data()})).sort((a,b)=>(a.name||'').localeCompare(b.name||'','fr'));
    if(state.role==='admin'){const staff=await KB.db.collection('staff').get();state.staff=staff.docs.map(doc=>({id:doc.id,...doc.data()}))}
    shell();loadOrders();backfillThumbs();
  }catch(error){console.error(error);root.innerHTML=`<div class="login-wrap"><div class="login-card">${brand()}<h1>Accès indisponible</h1><p>${esc(error.message)}</p><button class="ghost" id="retry-admin">Réessayer</button></div></div>`;root.querySelector('#retry-admin').addEventListener('click',()=>location.reload())}
});
