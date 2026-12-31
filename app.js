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
  try {
    const { plans } = await api('/api/plans');
    renderPlans(plans);
  } catch (e) {
    $('#plans').innerHTML = `<div class="empty">Não consegui carregar os planos agora.<br><span class="small">${esc(e.message)}</span></div>`;
  }
  // Link de entrega (?pedido=1&token=...) abre direto o acesso comprado.
  const params = new URLSearchParams(location.search);
  if (params.get('pedido') && params.get('token')) showOrder(params.get('pedido'), params.get('token'));
}

function renderPlans(plans) {
  if (!plans.length) {
    $('#plans').innerHTML = '<div class="empty">Nenhum plano disponível no momento. Volte em breve.</div>';
    return;
  }
  $('#plans').innerHTML = plans.map((p) => `
    <article class="plan ${p.highlight ? 'highlight' : ''}">
      ${p.highlight ? '<span class="tag">Mais escolhido</span>' : ''}
      <h3>${esc(p.name)}</h3>
      ${p.duration_label ? `<div class="duration">${esc(p.duration_label)}</div>` : ''}
      ${p.description ? `<p class="desc">${esc(p.description)}</p>` : ''}
      ${p.features.length ? `<ul>${p.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
      <div class="price">
        ${p.old_price_brl ? `<span class="old">${fmt(p.old_price_brl)}</span>` : ''}
        <span class="now">${fmt(p.price_brl)}</span>
      </div>
      <button class="btn" data-buy="${p.id}" ${p.sold_out ? 'disabled' : ''}>${p.sold_out ? 'Esgotado' : 'Comprar agora'}</button>
      ${!p.sold_out && p.stock_available <= 3 ? `<div class="stock-note low">Restam só ${p.stock_available} neste plano</div>` : ''}
    </article>`).join('');
  document.querySelectorAll('[data-buy]').forEach((btn) => {
    btn.addEventListener('click', () => openCheckout(plans.find((p) => p.id === Number(btn.dataset.buy))));
  });
}

function openModal(html) { $('#modal-body').innerHTML = html; $('#modal-back').classList.add('open'); }
function closeModal() {
  $('#modal-back').classList.remove('open');
  clearInterval(pollTimer);
  if (cardBrick) { cardBrick.unmount?.(); cardBrick = null; }
}
$('#modal-close').addEventListener('click', closeModal);
$('#modal-back').addEventListener('click', (e) => { if (e.target.id === 'modal-back') closeModal(); });

function openCheckout(plan) {
  selectedPlan = plan;
  const cardEnabled = storeConfig?.gateways?.card;
  openModal(`
    <h3>${esc(plan.name)}</h3>
    <p class="muted">${plan.duration_label ? esc(plan.duration_label) + ' · ' : ''}<b style="color:var(--text)">${fmt(plan.price_brl)}</b></p>
    <div class="field"><label for="buyer-name">Seu nome</label><input id="buyer-name" autocomplete="name" placeholder="Como podemos te chamar?"></div>
    <div class="field"><label for="buyer-email">Seu e-mail (o acesso também vai para ele)</label>
      <input id="buyer-email" type="email" autocomplete="email" placeholder="voce@email.com"></div>
    <div class="tabs">
      <button id="tab-pix" class="active">💠 Pix</button>
      <button id="tab-card" ${cardEnabled ? '' : 'disabled title="Cartão indisponível no momento"'}>💳 Cartão</button>
    </div>
    <div id="pay-area"></div>
    <div class="msg" id="pay-msg"></div>
    <p class="small" style="text-align:center">Pagamento processado pelo Mercado Pago. Entrega automática após a aprovação.</p>`);
  const showPix = () => {
    $('#tab-pix').classList.add('active'); $('#tab-card').classList.remove('active');
    if (cardBrick) { cardBrick.unmount?.(); cardBrick = null; }
    $('#pay-area').innerHTML = `<button class="btn" id="pay-pix">Gerar Pix de ${fmt(plan.price_brl)}</button>`;
    $('#pay-pix').addEventListener('click', payPix);
  };
  const showCard = () => {
    $('#tab-card').classList.add('active'); $('#tab-pix').classList.remove('active');
    $('#pay-area').innerHTML = '<div id="card-brick"></div>';
    mountCardBrick(plan);
  };
  $('#tab-pix').addEventListener('click', showPix);
  if (cardEnabled) $('#tab-card').addEventListener('click', showCard);
  showPix();
}

function buyer() {
  return { name: $('#buyer-name').value.trim(), email: $('#buyer-email').value.trim() };
}
function payError(message) {
  const el = $('#pay-msg');
  if (el) { el.className = 'msg err'; el.textContent = message; }
}
function validBuyer() {
  const { email } = buyer();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { payError('Informe um e-mail válido — é para ele que o acesso também será enviado.'); return false; }
  return true;
}

async function payPix() {
  if (!validBuyer()) return;
  const btn = $('#pay-pix');
  btn.disabled = true; btn.textContent = 'Gerando Pix…';
  try {
    const data = await api('/api/checkout/pix', {
      method: 'POST',
      body: JSON.stringify({ plan_id: selectedPlan.id, ...buyer() }),
    });
    openModal(`
      <h3>Pague com Pix</h3>
      <p class="muted">${esc(selectedPlan.name)} · <b style="color:var(--text)">${fmt(data.amount_brl)}</b></p>
      ${data.qr_code_base64 ? `<img class="qr" alt="QR Code Pix" src="data:image/png;base64,${data.qr_code_base64}">` : ''}
      <div class="field"><label>Pix copia e cola</label>
        <div class="copy-row"><input id="pix-code" readonly value="${esc(data.qr_code || '')}">
        <button class="btn" id="copy-pix">Copiar</button></div></div>
      <div class="spinner"></div>
      <p class="muted" style="text-align:center">Aguardando o pagamento… Assim que aprovar, seu acesso aparece aqui e chega no seu e-mail. Não feche esta tela.</p>`);
    $('#copy-pix').addEventListener('click', async () => {
      await navigator.clipboard.writeText($('#pix-code').value).catch(() => $('#pix-code').select());
      $('#copy-pix').textContent = 'Copiado ✓';
    });
    pollOrder(data.order_id, data.order_token);
  } catch (e) {
    btn.disabled = false; btn.textContent = `Gerar Pix de ${fmt(selectedPlan.price_brl)}`;
    payError(e.message);
  }
}

async function mountCardBrick(plan) {
  try {
    const mp = new window.MercadoPago(storeConfig.mercadopago_public_key, { locale: 'pt-BR' });
    cardBrick = await mp.bricks().create('cardPayment', 'card-brick', {
      initialization: { amount: plan.price_brl },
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
            if (data.status === 'approved' && data.order) renderDelivery(data.order);
            else {
              openModal(`<h3>Pagamento em análise</h3><div class="spinner"></div>
                <p class="muted" style="text-align:center">O banco está confirmando. Assim que aprovar, seu acesso aparece aqui e chega no seu e-mail.</p>`);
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
      if (order.status === 'delivered') { clearInterval(pollTimer); renderDelivery(order); }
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
    if (order.status === 'delivered') renderDelivery(order);
    else if (order.status === 'pending') {
      openModal('<h3>Aguardando pagamento</h3><div class="spinner"></div><p class="muted" style="text-align:center">Assim que o pagamento aprovar, seu acesso aparece aqui.</p>');
      pollOrder(orderId, token);
    }
  } catch { /* link inválido: só mostra a vitrine */ }
}

function renderDelivery(order) {
  const d = order.delivery || {};
  openModal(`
    <h3>🎉 Pagamento aprovado!</h3>
    <p class="muted">Seu acesso ao plano <b style="color:var(--text)">${esc(order.plan_name)}</b> está liberado e também foi enviado para <b style="color:var(--text)">${esc(order.email)}</b>.</p>
    <div class="delivery">
      <div class="row"><label>Login</label><div class="val"><code>${esc(d.login)}</code><button class="btn" data-copy="${esc(d.login)}">Copiar</button></div></div>
      <div class="row"><label>Senha</label><div class="val"><code>${esc(d.password)}</code><button class="btn" data-copy="${esc(d.password)}">Copiar</button></div></div>
      <div class="row"><label>Link de acesso</label><div class="val"><code>${esc(d.link)}</code><button class="btn" data-copy="${esc(d.link)}">Copiar</button></div></div>
      ${d.note ? `<div class="row"><label>Observação</label><div class="val"><code>${esc(d.note)}</code></div></div>` : ''}
    </div>
    <a class="btn" style="display:block;text-align:center;text-decoration:none" href="${esc(d.link)}" target="_blank" rel="noopener">Abrir meu acesso</a>
    <p class="small" style="text-align:center;margin-top:14px">Guarde o e-mail com esses dados e não compartilhe seu login.</p>`);
  document.querySelectorAll('[data-copy]').forEach((btn) => btn.addEventListener('click', async () => {
    await navigator.clipboard.writeText(btn.dataset.copy).catch(() => {});
    btn.textContent = 'Copiado ✓';
  }));
  loadStorePlansOnly();
}
async function loadStorePlansOnly() {
  try { const { plans } = await api('/api/plans'); renderPlans(plans); } catch {}
}

loadStore();
