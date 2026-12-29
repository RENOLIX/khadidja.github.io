// The DZD checkout stores orders directly in Firestore.
// It serves the order page (whole cart) and the "Acheter maintenant" panel of a product page (one product).
const checkoutBeforeFirebase = checkoutPage;
checkoutPage = function () {
  let html = checkoutBeforeFirebase();
  if (currentCurrency() !== 'DZD') return html;
  html = html.replace('<label>E-mail <input name="email" type="email" autocomplete="email" maxlength="120" dir="ltr"></label>', '');
  html = html.replace('Votre demande s’ouvrira dans votre messagerie pour être envoyée à la boutique.', 'Votre commande sera enregistrée et visible par notre équipe.');
  html = html.replace('PRÉPARER LA COMMANDE', 'CONFIRMER LA COMMANDE');
  if (typeof legalCheckoutNotice === 'function') html = html.replace('<button class="button button-dark checkout-submit"', legalCheckoutNotice() + '<button class="button button-dark checkout-submit"');
  html = html.replace('<input name="commune" autocomplete="address-level2" required maxlength="80">', '<select name="commune" id="checkout-commune" required disabled><option value="">Choisir une wilaya d’abord</option></select><small id="commune-feedback" aria-live="polite"></small><button type="button" id="retry-communes" hidden>Réessayer</button>');
  return html;
};

// Delivery prices come from the shop's own grid (shipping-data.js): one price per wilaya,
// at home and at a Yalidine office. A price of 0 means the option is not offered.
function deliveryRates(wilayaIndex) {
  const zone = wilayaIndex === '' ? null : SHIPPING_WILAYAS[Number(wilayaIndex)];
  if (!zone) return null;
  const price = fee => Number.isInteger(fee) && fee > 0 ? fee : null;
  return {home: price(zone.home), desk: price(zone.desk)};
}

// The commune list is only bundled with the order page; product pages load it on demand.
let kbCommunesLoading = null;
function kbLoadCommunes() {
  if (window.KB_COMMUNES) return Promise.resolve();
  if (!kbCommunesLoading) kbCommunesLoading = kbLoadScript(link('/communes-data.js?v=1')).catch(error => { kbCommunesLoading = null; throw error; });
  return kbCommunesLoading;
}

setupCheckout = function () {
  const form = document.querySelector('#checkout-form');
  if (!form || currentCurrency() !== 'DZD') return;
  const wilaya = form.querySelector('#wilaya');
  const home = form.querySelector('[value="home"]');
  const desk = form.querySelector('[value="desk"]');
  const result = document.querySelector('#checkout-result');
  const commune = form.elements.commune;
  const communeFeedback = form.querySelector('#commune-feedback');
  const retryCommunes = form.querySelector('#retry-communes');
  const submitButton = form.querySelector('.checkout-submit');
  const buyNow = Boolean(window.KB_BUY_NOW);
  const valid = fee => Number.isInteger(fee) && fee > 0;
  let communeList = [], communeGeneration = 0, submitting = false;
  async function updateCommunes() {
    const generation = ++communeGeneration;
    const previousCommune = commune.value;
    communeList = []; commune.disabled = true; retryCommunes.hidden = true;
    commune.replaceChildren(new Option(tr('Choisir une wilaya d’abord'), ''));
    communeFeedback.textContent = '';
    update();
    if (wilaya.value === '') return;
    try {
      commune.replaceChildren(new Option(tr('Chargement…'), ''));
      await kbLoadCommunes();
      if (generation !== communeGeneration || !form.isConnected) return;
      const list = KB.yalidine.localCommunes(Number(wilaya.value) + 1);
      communeList = list;
      commune.replaceChildren(new Option(tr(list.length ? 'Choisir une commune' : 'Aucune commune livrable dans cette wilaya.'), ''));
      list.forEach(c => commune.add(new Option(c.name, String(c.id))));
      commune.disabled = !list.length;
      if (list.some(c => String(c.id) === previousCommune)) commune.value = previousCommune;
    } catch (error) {
      if (generation !== communeGeneration || !form.isConnected) return;
      commune.replaceChildren(new Option(tr('Choisir une commune'), ''));
      communeFeedback.textContent = tr('Liste des communes indisponible. Réessayez.'); retryCommunes.hidden = false;
    }
    update();
  }
  function update() {
    const rates = deliveryRates(wilaya.value);
    home.disabled = Boolean(rates) && !valid(rates.home);
    desk.disabled = Boolean(rates) && !valid(rates.desk);
    if (desk.disabled && desk.checked) home.checked = true;
    if (home.disabled && home.checked && !desk.disabled) desk.checked = true;
    const label = fee => rates ? (valid(fee) ? money(fee) : tr('Indisponible')) : '—';
    document.querySelector('#home-price').textContent = label(rates?.home);
    document.querySelector('#desk-price').textContent = label(rates?.desk);
    document.querySelector('#home-price').dir = document.querySelector('#desk-price').dir = 'ltr';
    const isDesk = desk.checked;
    form.querySelector('#address-field').hidden = isDesk;
    form.elements.address.required = !isDesk;
    form.querySelector('#office-field').hidden = !isDesk;
    const fee = rates ? (isDesk ? rates.desk : rates.home) : null;
    const subtotal = checkoutTotal();
    const subtotalField = document.querySelector('#subtotal');
    if (subtotalField) subtotalField.textContent = money(subtotal);
    document.querySelector('#shipping-total').textContent = valid(fee) ? money(fee) : tr(rates ? 'Indisponible' : 'Choisir une wilaya');
    document.querySelector('#shipping-total').dir = 'ltr';
    document.querySelector('#grand-total').textContent = valid(fee) ? money(subtotal + fee) : '—';
    submitButton.disabled = submitting || !valid(fee);
  }
  wilaya.addEventListener('change', updateCommunes);
  retryCommunes.addEventListener('click', updateCommunes);
  [commune, home, desk].forEach(element => element.addEventListener('change', update));
  // The product page announces a new size or quantity with this event.
  form.addEventListener('kb:items', update);
  updateCommunes();
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submitting) return;
    const phone = form.elements.phone.value.trim();
    if (!/^(?:0[567]\d{8}|\+213[567]\d{8})$/.test(phone)) {
      form.elements.phone.setCustomValidity('Numéro algérien invalide.');
      form.elements.phone.reportValidity();
      form.elements.phone.addEventListener('input', () => form.elements.phone.setCustomValidity(''), {once:true});
      return;
    }
    if (!form.reportValidity()) return;
    const wilayaId = Number(wilaya.value) + 1;
    const selectedCommune = communeList.find(c => c.id === Number(commune.value) && c.wilayaId === wilayaId);
    if (!selectedCommune) { result.hidden = false; result.textContent = 'Choisissez votre commune dans la liste avant de confirmer.'; return; }
    const isDesk = desk.checked;
    const rates = deliveryRates(wilaya.value);
    const shippingFee = isDesk ? rates?.desk : rates?.home;
    if (!valid(shippingFee)) { result.hidden = false; result.textContent = tr('Livraison indisponible pour cette commune.'); return; }
    submitting = true;
    const fields = [...form.querySelectorAll('input,select,textarea')];
    const disabledBefore = fields.map(field => field.disabled);
    fields.forEach(field => field.disabled = true);
    submitButton.disabled = true;
    submitButton.textContent = 'ENREGISTREMENT…';
    result.hidden = false;
    result.textContent = '';
    try {
      if (!window.KB) throw new Error('La connexion aux commandes est indisponible. Réessayez dans un instant.');
      await KB.ready();
      const credential = KB.auth.currentUser || (await KB.auth.signInAnonymously()).user;
      const items = checkoutItems().map(item => {
        const product = byId(item.id);
        if (!product) throw new Error('Un article n’est plus disponible. Actualisez la page.');
        return {productId:product.id, name:product._source?.name || product.name, color:product._source?.color || product.color, size:item.size, quantity:item.quantity, unitPrice:product.price};
      });
      if (!items.length) throw new Error('Votre panier est vide.');
      const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
      const order = {
        customerUid: credential.uid,
        customer: {name:form.elements.name.value.trim(), phone},
        delivery: {wilayaCode:String(wilayaId).padStart(2,'0'), wilaya:selectedCommune.wilaya, commune:selectedCommune.name, communeId:selectedCommune.id, method:isDesk?'bureau':'domicile', address:isDesk?'':form.elements.address.value.trim(), office:isDesk?form.elements.office.value.trim():''},
        notes: form.elements.notes.value.trim(),
        items, subtotal, shippingFee, total:subtotal+shippingFee,
        shippingRate: {source:'grille-boutique', toWilaya:wilayaId, communeId:selectedCommune.id},
        channel: buyNow ? 'acheter-maintenant' : 'panier',
        currency:'DZD', payment:'livraison', status:'nouvelle',
        terms: {version:'2026-09-29', acceptedAt:KB.serverTime()},
        createdAt:KB.serverTime(), updatedAt:KB.serverTime()
      };
      const saved = await KB.db.collection('orders').add(order);
      // The thank-you page can attribute a Purchase only to this saved order.
      // Keep product and amount data for this tab; never put customer details in the pixel.
      if (window.KBCookies?.hasConsent('marketing')) {
        try {
          sessionStorage.setItem('khadidja-meta-purchase-v1', JSON.stringify({
            ref:saved.id, items, total:order.total, currency:order.currency
          }));
        } catch { /* The order remains valid if browser storage is unavailable. */ }
      }
      // "Acheter maintenant" leaves the cart as it was.
      if (!buyNow) { saveCart([]); updateCount(); }
      location.href = link(`/merci/?ref=${encodeURIComponent(saved.id)}`);
    } catch (error) {
      console.error('Commande Firebase', error);
      submitting = false;
      fields.forEach((field, index) => field.disabled = disabledBefore[index]);
      result.innerHTML = `<strong>La commande n’a pas été enregistrée.</strong><p>${escapeHtml(error.message || 'Veuillez réessayer.')}</p>`;
      submitButton.innerHTML = `CONFIRMER LA COMMANDE ${svg('arrow')}`;
      update();
    }
  });
};

// "Acheter maintenant": the order form opens inside the product page for this product only.
const productPageBeforeBuyNow = productPage;
productPage = function (product) {
  const html = productPageBeforeBuyNow(product);
  const soldOut = typeof KB_STOCK === 'function' && KB_STOCK(product) === 0;
  const start = html.indexOf('id="add-cart"');
  const end = start < 0 ? -1 : html.indexOf('</button>', start);
  if (end < 0) return html;
  const extra = `<button type="button" class="button buy-now" id="buy-now" aria-expanded="false" aria-controls="buy-now-panel"${soldOut ? ' disabled' : ''}>ACHETER MAINTENANT ${svg('arrow')}</button><section class="buy-now-panel pro-checkout" id="buy-now-panel" hidden></section>`;
  return html.slice(0, end + 9) + extra + html.slice(end + 9);
};

const setupProductBeforeBuyNow = setupProduct;
setupProduct = function (product) {
  setupProductBeforeBuyNow(product);
  window.KB_BUY_NOW = null;
  const button = document.querySelector('#buy-now');
  const panel = document.querySelector('#buy-now-panel');
  if (!button || !panel) return;
  const choice = () => ({
    size: document.querySelector('[data-size][aria-pressed="true"]')?.dataset.size,
    quantity: Number(document.querySelector('#product-qty')?.textContent) || 1
  });
  // Keep the open form in step when the size or quantity changes.
  function syncItems() {
    if (panel.hidden) return;
    const {size, quantity} = choice();
    if (!size) return;
    window.KB_BUY_NOW = [{id:product.id, size, quantity}];
    const line = panel.querySelector('.checkout-item small');
    if (line) line.textContent = `${product.color} · ${tr('Taille')} ${size} · ${tr('Qté')} ${quantity}`;
    panel.querySelector('#checkout-form')?.dispatchEvent(new Event('kb:items'));
  }
  document.querySelectorAll('[data-size],[data-qty]').forEach(control => control.addEventListener('click', syncItems));
  function close() {
    panel.hidden = true;
    panel.replaceChildren();
    window.KB_BUY_NOW = null;
    button.setAttribute('aria-expanded', 'false');
  }
  button.addEventListener('click', () => {
    const {size, quantity} = choice();
    if (!size) {
      document.querySelector('#size-error').textContent = tr('Veuillez choisir une taille.');
      document.querySelector('.size-options')?.scrollIntoView({behavior:'smooth', block:'center'});
      return;
    }
    window.KB_BUY_NOW = [{id:product.id, size, quantity}];
    if (panel.hidden) {
      const page = document.createElement('template');
      page.innerHTML = checkoutPage().replace(/(href|src)="\//g, `$1="${BASE}/`);
      const layout = page.content.querySelector('.cart-layout');
      if (!layout) { location.href = link('/commande/'); return; }
      panel.innerHTML = `<div class="buy-now-head"><h2>FINALISER MA COMMANDE</h2><button type="button" class="buy-now-close" aria-label="Fermer">×</button></div>`;
      panel.append(layout);
      panel.hidden = false;
      button.setAttribute('aria-expanded', 'true');
      panel.querySelector('.buy-now-close').addEventListener('click', () => { close(); button.focus(); });
      setupCheckout();
      if (typeof translateDOM === 'function') translateDOM();
      window.dispatchEvent(new CustomEvent('kb:buy-now'));
      // Prepare the order connection while the customer fills in the form.
      if (window.KB) KB.ready().catch(() => {});
    } else syncItems();
    panel.scrollIntoView({behavior:'smooth', block:'start'});
  });
};
