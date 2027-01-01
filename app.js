const API = window.GP_API_BASE || '';
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
let storeConfig = null;
let selectedPlan = null;
let pollTimer = null;
let cardBrick = null;

async function api(path, options = {}) {
  const res = await fetch(API + path, { headers: { 'Content-Type': 'application/json' }, ...options });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Algo deu errado. Tente de novo.');
  return data;
}

async function loadStore() {
  $('#year').textContent = new Date().getFullYear();
  try {
    storeConfig = await api('/api/config');
    if (storeConfig.tagline) $('#tagline').textContent = storeConfig.tagline;
    const support = [];
    if (storeConfig.support_whatsapp) support.push(`Suporte no WhatsApp: <b>${esc(storeConfig.support_whatsapp)}</b>`);
    if (storeConfig.support_email) support.push(`Suporte por e-mail: <b>${esc(storeConfig.support_email)}</b>`);
    $('#support').innerHTML = support.join(' &nbsp;·&nbsp; ');
  } catch { /* vitrine continua com textos padrão */ }
  await loadPlans();
  const params = new URLSearchParams(location.search);
  if (params.get('pedido') && params.get('token')) showOrder(params.get('pedido'), params.get('token'));
}
async function loadPlans() {
  try {
    const { plans } = await api('/api/plans');
    renderPlans(plans);
  } catch (e) {
    $('#plans').innerHTML = `<div class="empty">Não consegui carregar os produtos agora.<br><span class="small">${esc(e.message)}</span></div>`;
  }
}

function planPhoto(p) {
  const n = String(p.name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const map = [
    [/kit|completo|colecao/, 'kit-completo', 'Os 5 books da coleção Panela Esperta em uma cozinha'],
    [/air\s*fryer/, 'air-fryer', 'Book de receitas de air fryer em uma cozinha, ao lado da air fryer'],
    [/salada/, 'saladas', 'Book de saladas em uma cozinha, com ingredientes frescos'],
    [/marmita/, 'marmitas-fit', 'Book de marmitas fit em uma cozinha, com marmitas organizadas'],
    [/hamburguer|burger/, 'hamburgueres', 'Book de hambúrgueres em uma cozinha, com hambúrguer na chapa'],
    [/caseira|jantar/, 'comida-caseira', 'Book de comida caseira em uma cozinha, com panela no fogão'],
  ];
  const hit = map.find(([re]) => re.test(n));
  return hit ? `<img class="plan-photo" src="assets/produtos/${hit[1]}.svg" alt="${hit[2]}" loading="lazy" width="900" height="675">` : '';
}
function renderPlans(plans) {
  if (!plans.length) {
    $('#plans').innerHTML = '<div class="empty">Nenhum produto disponível no momento. Volte em breve.</div>';
    return;
  }
  $('#plans').innerHTML = plans.map((p) => `
    <article class="plan ${p.highlight ? 'highlight' : ''}">
      ${p.highlight ? '<span class="tag">Oferta principal</span>' : ''}
      ${planPhoto(p)}
      <h3>${esc(p.name)}</h3>
      ${p.duration_label ? `<div class="duration">${esc(p.duration_label)}</div>` : ''}
      ${p.description ? `<p class="desc">${esc(p.description)}</p>` : ''}
      ${p.features.length ? `<ul>${p.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
      <div class="price">
        ${p.old_price_brl ? `<span class="old">${fmt(p.old_price_brl)}</span>` : ''}
        <span class="now">${fmt(p.price_brl)}</span>
        <div class="small">Entrega imediata em PDF · sem frete</div>
      </div>
      <button class="btn" data-buy="${p.id}">Comprar e baixar agora</button>
    </article>`).join('');
  document.querySelectorAll('[data-buy]').forEach((btn) => {
    btn.addEventListener('click', () => openCheckout(plans.find((p) => p.id === Number(btn.dataset.buy))));
  });
}

function openModal(html) { $('#modal-body').innerHTML = html; $('#modal-back').classList.add('open'); document.body.classList.add('modal-open'); }
function closeModal() {
  $('#modal-back').classList.remove('open');
  document.body.classList.remove('modal-open');
  clearInterval(pollTimer);
  if (cardBrick) { cardBrick.unmount?.(); cardBrick = null; }
}
$('#modal-close').addEventListener('click', closeModal);
$('#modal-back').addEventListener('click', (e) => { if (e.target.id === 'modal-back') closeModal(); });

function openCheckout(plan) {
  selectedPlan = plan;
  const total = plan.price_brl;
  const cardEnabled = storeConfig?.gateways?.card;
  openModal(`
    <h3>${esc(plan.name)}</h3>
    <p class="muted">Book digital em PDF, entrega imediata após o pagamento.<br>
    Total <b style="color:var(--text)">${fmt(total)}</b> · sem frete</p>
    <div class="field"><label for="buyer-name">Nome completo</label><input id="buyer-name" autocomplete="name"></div>
    <div class="field"><label for="buyer-email">E-mail (os books chegam nele)</label><input id="buyer-email" type="email" autocomplete="email" placeholder="voce@email.com"></div>
    <div class="field"><label for="buyer-phone">WhatsApp (com DDD)</label><input id="buyer-phone" autocomplete="tel" placeholder="(00) 00000-0000"></div>
    <div class="tabs">
      <button id="tab-pix" class="active">💠 Pix</button>
      <button id="tab-card" ${cardEnabled ? '' : 'disabled title="Cartão indisponível no momento"'}>💳 Cartão</button>
    </div>
    <div id="pay-area"></div>
    <div class="msg" id="pay-msg"></div>
    <p class="small" style="text-align:center">Pagamento pelo Mercado Pago. ${esc(storeConfig?.delivery_note || 'Entrega imediata após a confirmação do pagamento.')}</p>`);
  const showPix = () => {
    $('#tab-pix').classList.add('active'); $('#tab-card').classList.remove('active');
    if (cardBrick) { cardBrick.unmount?.(); cardBrick = null; }
    $('#pay-area').innerHTML = `<button class="btn" id="pay-pix">Gerar Pix de ${fmt(total)}</button>`;
    $('#pay-pix').addEventListener('click', payPix);
  };
  const showCard = () => {
    $('#tab-card').classList.add('active'); $('#tab-pix').classList.remove('active');
    $('#pay-area').innerHTML = '<div id="card-brick"></div>';
    mountCardBrick(plan, total);
  };
  $('#tab-pix').addEventListener('click', showPix);
  if (cardEnabled) $('#tab-card').addEventListener('click', showCard);
  showPix();
}

function buyer() {
  return {
    name: $('#buyer-name').value.trim(),
    email: $('#buyer-email').value.trim(),
    phone: $('#buyer-phone').value.trim(),
  };
}
function payError(message) {
  const el = $('#pay-msg');
  if (el) { el.className = 'msg err'; el.textContent = message; }
}
function validBuyer() {
  const b = buyer();
  if (b.name.length < 3) { payError('Informe seu nome.'); return false; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(b.email)) { payError('Informe um e-mail válido — os books são entregues nele.'); return false; }
  if (b.phone.replace(/\D/g, '').length < 10) { payError('Informe seu WhatsApp com DDD.'); return false; }
  return true;
}

async function payPix() {
  if (!validBuyer()) return;
  const btn = $('#pay-pix');
  const total = selectedPlan.price_brl;
  btn.disabled = true; btn.textContent = 'Gerando Pix…';
  try {
    const data = await api('/api/checkout/pix', {
      method: 'POST',
      body: JSON.stringify({ plan_id: selectedPlan.id, ...buyer() }),
    });
    openModal(`
      <h3>Pague com Pix</h3>
      <p class="muted">${esc(selectedPlan.name)} · total <b style="color:var(--text)">${fmt(data.amount_brl)}</b></p>
      ${data.qr_code_base64 ? `<img class="qr" alt="QR Code Pix" src="data:image/png;base64,${data.qr_code_base64}">` : ''}
      <div class="field"><label>Pix copia e cola</label>
        <div class="copy-row"><input id="pix-code" readonly value="${esc(data.qr_code || '')}">
        <button class="btn" id="copy-pix">Copiar</button></div></div>
      <div class="spinner"></div>
      <p class="muted" style="text-align:center">Aguardando o pagamento… Assim que aprovar, seus books são liberados aqui e no seu e-mail.</p>`);
    $('#copy-pix').addEventListener('click', async () => {
      await navigator.clipboard.writeText($('#pix-code').value).catch(() => $('#pix-code').select());
      $('#copy-pix').textContent = 'Copiado ✓';
    });
    pollOrder(data.order_id, data.order_token);
  } catch (e) {
    btn.disabled = false; btn.textContent = `Gerar Pix de ${fmt(total)}`;
    payError(e.message);
  }
}

let mpSdkPromise = null;
function loadMpSdk() {
  if (window.MercadoPago) return Promise.resolve();
  if (!mpSdkPromise) {
    mpSdkPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://sdk.mercadopago.com/js/v2';
      s.onload = resolve;
      s.onerror = () => { mpSdkPromise = null; reject(new Error('sdk')); };
      document.head.appendChild(s);
    });
  }
  return mpSdkPromise;
}

async function mountCardBrick(plan, total) {
  try {
    await loadMpSdk();
    const mp = new window.MercadoPago(storeConfig.mercadopago_public_key, { locale: 'pt-BR' });
    cardBrick = await mp.bricks().create('cardPayment', 'card-brick', {
      initialization: { amount: total },
      customization: { paymentMethods: { maxInstallments: 12 }, visual: { style: { theme: 'dark' } } },
      callbacks: {
        onReady: () => {},
        onError: () => payError('Não consegui carregar o formulário do cartão. Tente o Pix.'),
        onSubmit: (formData) => new Promise(async (resolve, reject) => {
          if (!validBuyer()) return reject();
          try {
            const data = await api('/api/checkout/card', {
              method: 'POST',
              body: JSON.stringify({ plan_id: plan.id, ...buyer(), ...formData }),
            });
            resolve();
            if (data.status === 'approved' && data.order) renderConfirmation(data.order);
            else {
              openModal(`<h3>Pagamento em análise</h3><div class="spinner"></div>
                <p class="muted" style="text-align:center">O banco está confirmando. Assim que aprovar, seus books são liberados aqui e no seu e-mail.</p>`);
              pollOrder(data.order_id, data.order_token);
            }
          } catch (e) { payError(e.message); reject(); }
        }),
      },
    });
  } catch { payError('Não consegui carregar o formulário do cartão. Tente o Pix.'); }
}

function pollOrder(orderId, token) {
  clearInterval(pollTimer);
  const check = async () => {
    try {
      const { order } = await api(`/api/orders/${orderId}?t=${encodeURIComponent(token)}`);
      if (['paid', 'shipped', 'delivered'].includes(order.status)) { clearInterval(pollTimer); renderConfirmation(order); }
      if (order.status === 'cancelled') {
        clearInterval(pollTimer);
        openModal(`<h3>Pagamento não concluído</h3>
          <p class="muted">Este pedido foi cancelado (Pix vencido ou pagamento recusado). Nenhum valor foi cobrado por este pedido.</p>
          <button class="btn" onclick="location.reload()">Tentar de novo</button>`);
      }
    } catch { /* tenta de novo no próximo ciclo */ }
  };
  pollTimer = setInterval(check, 4000);
  check();
}
async function showOrder(orderId, token) {
  try {
    const { order } = await api(`/api/orders/${orderId}?t=${encodeURIComponent(token)}`);
    if (['paid', 'shipped', 'delivered'].includes(order.status)) renderConfirmation(order);
    else if (order.status === 'pending') {
      openModal('<h3>Aguardando pagamento</h3><div class="spinner"></div><p class="muted" style="text-align:center">Assim que o pagamento aprovar, seus books são liberados aqui.</p>');
      pollOrder(orderId, token);
    }
  } catch { /* link inválido: só mostra a vitrine */ }
}
function renderConfirmation(order) {
  const downloads = order.downloads || [];
  openModal(`
    <h3>🎉 Pedido #${order.id} confirmado!</h3>
    <p class="muted">Pagamento aprovado. Baixe seus books agora — os mesmos links foram enviados para <b style="color:var(--text)">${esc(order.email)}</b> e valem por 30 dias.</p>
    <div class="delivery">
      <div class="row"><label>Produto</label><div class="val"><code>${esc(order.plan_name)}</code></div></div>
      <div class="row"><label>Total pago</label><div class="val"><code>${fmt(order.amount_brl)}</code></div></div>
      ${downloads.map((d) => `<div class="row"><label>${esc(d.title)}</label><div class="val"><a class="btn" href="${esc(d.url)}" download>⬇️ Baixar PDF</a></div></div>`).join('')}
    </div>
    <p class="muted">Guarde os PDFs no seu aparelho. Se os links vencerem ou não encontrar o e-mail, fale com o suporte informando o número do pedido.</p>
    <button class="btn" onclick="document.querySelector('#modal-close').click()">Fechar</button>`);
  loadPlans();
}

loadStore();
