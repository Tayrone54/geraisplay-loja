// Endereço do backend (VPS). No GitHub Pages / geraisplay.com.br a vitrine
// chama a API neste subdomínio. Se a loja inteira rodar na VPS, deixe vazio.
window.GP_API_BASE = '';
if (!window.GP_API_BASE && /(^|\.)geraisplay\.com\.br$|github\.io$/.test(location.hostname)) {
  window.GP_API_BASE = 'https://api.geraisplay.com.br';
}
