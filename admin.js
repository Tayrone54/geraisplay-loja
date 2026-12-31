const API = window.GP_API_BASE || '';
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
let token = sessionStorage.getItem('gp_admin_token') || '';
let plansCache = [];

async function api(path, options = {}) {
  const res = await fetch(API + path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(options.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) logout();
  if (!res.ok) throw new Error(data.error || 'Algo deu errado.');
  return data;
}
function msg(text, ok = true) {
  const el = $('#admin-msg');
  el.className = 'msg ' + (ok ? 'ok' : 'err');
  el.textContent = text;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  setTimeout(() => { el.className = 'msg'; }, 7000);
}
const STATUS = {
  pending: 'Aguardando pagamento', paid: 'Aguardando envio', shipped: 'Postado',
  delivered: 'Entregue', cancelled: 'Cancelado', sent: 'E-mail enviado', failed: 'E-mail falhou',
};
const pill = (s) => `<span class="pill ${esc(s)}">${esc(STATUS[s] || s)}</span>`;

async function login() {
  try {
    const data = await api('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ username: $('#login-user').value.trim(), password: $('#login-pass').value }),
    });
    token = data.token;
    sessionStorage.setItem('gp_admin_token', token);
    showAdmin();
  } catch (e) {
    const el = $('#login-msg'); el.className = 'msg err'; el.textContent = e.message;
  }
}
function logout() {
  token = ''; sessionStorage.removeItem('gp_admin_token');
  $('#admin-view').style.display = 'none';
  $('#login-view').style.display = 'block';
  $('#logout').style.display = 'none';
}
async function showAdmin() {
  $('#login-view').style.display = 'none';
  $('#admin-view').style.display = 'block';
  $('#logout').style.display = 'inline-block';
  await refreshAll();
}
async function refreshAll() {
  try {
    const [dash, plansData, ordersData, settingsData] = await Promise.all([
      api('/api/admin/dashboard'), api('/api/admin/plans'), api('/api/admin/orders'), api('/api/admin/settings'),
    ]);
    plansCache = plansData.plans;
    $('#stats').innerHTML = [
      [fmt(dash.revenue_brl), 'em vendas pagas'],
      [dash.orders_to_ship, 'aguardando envio'],
      [dash.orders_shipped, 'postados'],
      [dash.orders_delivered, 'entregues'],
      [dash.orders_pending, 'aguardando pagamento'],
      [dash.email_failed, 'e-mails com falha'],
    ].map(([v, l]) => `<div class="stat"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('');
    renderPlans(); renderOrders(ordersData.orders); fillSettings(settingsData.settings);
  } catch (e) { msg(e.message, false); }
}

function renderPlans() {
  $('#plans-table').innerHTML = plansCache.length ? `<table><thead><tr><th>Produto</th><th>Preço</th><th>Estoque</th><th>Status</th><th></th></tr></thead><tbody>
    ${plansCache.map((p) => `<tr>
      <td><b>${esc(p.name)}</b>${p.duration_label ? `<br><span class="small">${esc(p.duration_label)}</span>` : ''}</td>
      <td>${fmt(p.price_brl)}${p.old_price_brl ? `<br><span class="small"><s>${fmt(p.old_price_brl)}</s></span>` : ''}</td>
      <td>${p.stock_available === null ? 'Ilimitado' : p.stock_available + ' exemplar(es)'}</td>
      <td>${p.active ? pill('delivered').replace('Entregue', 'Ativo') : pill('cancelled').replace('Cancelado', 'Inativo')}</td>
      <td style="white-space:nowrap">
        <button class="btn small-btn ghost" data-edit-plan="${p.id}">Editar</button>
        <button class="btn small-btn ghost" data-del-plan="${p.id}">Excluir</button>
      </td></tr>`).join('')}
    </tbody></table>` : '<p class="small">Nenhum produto criado ainda. Crie o primeiro abaixo.</p>';
  document.querySelectorAll('[data-edit-plan]').forEach((b) => b.addEventListener('click', () => editPlan(Number(b.dataset.editPlan))));
  document.querySelectorAll('[data-del-plan]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('Excluir este produto? Se ele já tiver pedidos, será apenas desativado.')) return;
    try { const r = await api('/api/admin/plans/' + b.dataset.delPlan, { method: 'DELETE' }); msg(r.message || 'Produto excluído.'); refreshAll(); }
    catch (e) { msg(e.message, false); }
  }));
}
function editPlan(id) {
  const p = plansCache.find((x) => x.id === id);
  if (!p) return;
  $('#plan-id').value = p.id;
  $('#plan-name').value = p.name;
  $('#plan-price').value = String(p.price_brl).replace('.', ',');
  $('#plan-old-price').value = p.old_price_brl ? String(p.old_price_brl).replace('.', ',') : '';
  $('#plan-duration').value = p.duration_label || '';
  $('#plan-sort').value = p.sort || 0;
  $('#plan-stock').value = p.stock_quantity === null ? '' : p.stock_quantity;
  $('#plan-desc').value = p.description || '';
  $('#plan-features').value = (p.features || []).join('\n');
  $('#plan-highlight').checked = !!p.highlight;
  $('#plan-active').checked = !!p.active;
  $('#plan-form-title').textContent = 'Editar produto: ' + p.name;
  $('#plan-cancel').style.display = 'inline-block';
  $('#plan-name').scrollIntoView({ behavior: 'smooth', block: 'center' });
}
function resetPlanForm() {
  ['plan-id', 'plan-name', 'plan-price', 'plan-old-price', 'plan-duration', 'plan-desc', 'plan-features', 'plan-stock'].forEach((id) => { $('#' + id).value = ''; });
  $('#plan-sort').value = 0; $('#plan-highlight').checked = false; $('#plan-active').checked = true;
  $('#plan-form-title').textContent = 'Novo produto';
  $('#plan-cancel').style.display = 'none';
}
async function savePlan() {
  const id = $('#plan-id').value;
  const body = {
    name: $('#plan-name').value, price_brl: $('#plan-price').value,
    old_price_brl: $('#plan-old-price').value || null,
    duration_label: $('#plan-duration').value, sort: Number($('#plan-sort').value || 0),
    stock_quantity: $('#plan-stock').value === '' ? null : Number($('#plan-stock').value),
    description: $('#plan-desc').value, features: $('#plan-features').value,
    highlight: $('#plan-highlight').checked, active: $('#plan-active').checked,
  };
  try {
    await api(id ? '/api/admin/plans/' + id : '/api/admin/plans', { method: id ? 'PUT' : 'POST', body: JSON.stringify(body) });
    msg(id ? 'Produto atualizado.' : 'Produto criado e já visível na loja.');
    resetPlanForm(); refreshAll();
  } catch (e) { msg(e.message, false); }
}

function renderOrders(orders) {
  $('#orders-table').innerHTML = orders.length ? `<table><thead><tr><th>#</th><th>Cliente e endereço</th><th>Produto</th><th>Total</th><th>Status</th><th>Ações</th></tr></thead><tbody>
    ${orders.map((o) => `<tr>
      <td>${o.id}<br><span class="small">${new Date(o.created_at).toLocaleString('pt-BR')}</span></td>
      <td><b>${esc(o.customer_name || '—')}</b><br><span class="small">${esc(o.email)}${o.phone ? ' · ' + esc(o.phone) : ''}</span>
        <br><span class="small">${esc(o.address_line)}</span></td>
      <td>${esc(o.plan_name)}<br><span class="small">${o.payment_method === 'pix' ? 'Pix' : 'Cartão'}</span></td>
      <td>${fmt(o.amount_brl)}<br><span class="small">frete ${o.shipping_brl ? fmt(o.shipping_brl) : 'grátis'}</span></td>
      <td>${pill(o.status)}
        ${o.tracking_code ? `<br><span class="small">Rastreio: ${esc(o.tracking_code)}</span>` : ''}
        ${o.cancel_reason ? `<br><span class="small">${esc(o.cancel_reason)}</span>` : ''}
        <br><span class="small">${o.email_status === 'failed' ? '⚠️ e-mail de confirmação falhou' : ''}${o.shipping_email_status === 'failed' ? ' ⚠️ e-mail de rastreio falhou' : ''}</span></td>
      <td style="min-width:210px">
        ${o.status === 'paid' ? `<div class="copy-row"><input id="tracking-${o.id}" placeholder="Código de rastreio">
          <button class="btn small-btn" data-ship="${o.id}">Postar</button></div>` : ''}
        ${o.status === 'shipped' ? `<button class="btn small-btn ghost" data-delivered="${o.id}">Marcar entregue</button>` : ''}
        ${['paid', 'shipped', 'delivered'].includes(o.status) ? `<button class="btn small-btn ghost" data-resend="${o.id}" data-kind="${o.status === 'paid' ? 'confirmation' : 'shipped'}">Reenviar e-mail</button>` : ''}
      </td>
    </tr>`).join('')}
    </tbody></table>` : '<p class="small">Nenhum pedido ainda.</p>';
  document.querySelectorAll('[data-ship]').forEach((b) => b.addEventListener('click', async () => {
    const tracking = document.querySelector('#tracking-' + b.dataset.ship).value.trim();
    if (!tracking && !confirm('Postar sem código de rastreio? O cliente recebe o e-mail de postagem sem código.')) return;
    try {
      const r = await api(`/api/admin/orders/${b.dataset.ship}/ship`, { method: 'POST', body: JSON.stringify({ tracking_code: tracking }) });
      msg(r.email_sent ? 'Pedido postado e rastreio enviado ao cliente.' : 'Pedido postado, mas o e-mail falhou: ' + r.email_error, r.email_sent);
      refreshAll();
    } catch (e) { msg(e.message, false); }
  }));
  document.querySelectorAll('[data-delivered]').forEach((b) => b.addEventListener('click', async () => {
    try { await api(`/api/admin/orders/${b.dataset.delivered}/delivered`, { method: 'POST', body: '{}' }); msg('Pedido marcado como entregue.'); refreshAll(); }
    catch (e) { msg(e.message, false); }
  }));
  document.querySelectorAll('[data-resend]').forEach((b) => b.addEventListener('click', async () => {
    try { await api(`/api/admin/orders/${b.dataset.resend}/resend-email`, { method: 'POST', body: JSON.stringify({ kind: b.dataset.kind }) }); msg('E-mail reenviado ao cliente.'); refreshAll(); }
    catch (e) { msg(e.message, false); }
  }));
}

function fillSettings(s) {
  $('#set-store-name').value = s.store_name || '';
  $('#set-tagline').value = s.tagline || '';
  $('#set-whatsapp').value = s.support_whatsapp || '';
  $('#set-support-email').value = s.support_email || '';
  $('#set-shipping-fixed').value = s.shipping_fixed_brl ? String(s.shipping_fixed_brl).replace('.', ',') : '';
  $('#set-free-shipping').value = s.free_shipping_min_brl ? String(s.free_shipping_min_brl).replace('.', ',') : '';
  $('#set-shipping-note').value = s.shipping_note || '';
  $('#set-mp-public').value = s.mercadopago_public_key || '';
  $('#mp-token-state').textContent = s.mercadopago_access_token_set ? '(já configurado)' : '(não configurado)';
  $('#set-smtp-host').value = s.smtp_host || '';
  $('#set-smtp-port').value = s.smtp_port || 587;
  $('#set-smtp-user').value = s.smtp_user || '';
  $('#smtp-pass-state').textContent = s.smtp_pass_set ? '(já configurada)' : '(não configurada)';
  $('#set-email-from').value = s.email_from || '';
  $('#set-smtp-secure').checked = !!s.smtp_secure;
}
async function saveSettings() {
  try {
    await api('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify({
        store_name: $('#set-store-name').value, tagline: $('#set-tagline').value,
        support_whatsapp: $('#set-whatsapp').value, support_email: $('#set-support-email').value,
        shipping_fixed_brl: $('#set-shipping-fixed').value || 0,
        free_shipping_min_brl: $('#set-free-shipping').value || null,
        shipping_note: $('#set-shipping-note').value,
        mercadopago_public_key: $('#set-mp-public').value,
        mercadopago_access_token: $('#set-mp-token').value,
        smtp_host: $('#set-smtp-host').value, smtp_port: Number($('#set-smtp-port').value),
        smtp_user: $('#set-smtp-user').value, smtp_pass: $('#set-smtp-pass').value,
        email_from: $('#set-email-from').value, smtp_secure: $('#set-smtp-secure').checked,
      }),
    });
    $('#set-mp-token').value = ''; $('#set-smtp-pass').value = '';
    msg('Configurações salvas.');
    refreshAll();
  } catch (e) { msg(e.message, false); }
}

$('#login-btn').addEventListener('click', login);
$('#login-pass').addEventListener('keydown', (e) => { if (e.key === 'Enter') login(); });
$('#logout').addEventListener('click', logout);
$('#plan-save').addEventListener('click', savePlan);
$('#plan-cancel').addEventListener('click', resetPlanForm);
$('#settings-save').addEventListener('click', saveSettings);
$('#pw-save').addEventListener('click', async () => {
  try {
    await api('/api/admin/change-password', {
      method: 'POST',
      body: JSON.stringify({ current_password: $('#pw-current').value, new_password: $('#pw-new').value }),
    });
    msg('Senha do painel trocada.');
    $('#pw-current').value = ''; $('#pw-new').value = '';
  } catch (e) { msg(e.message, false); }
});

if (token) showAdmin();
