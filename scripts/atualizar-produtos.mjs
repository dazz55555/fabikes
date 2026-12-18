// Lê data/links.json, busca cada anúncio na API do Mercado Livre
// e grava data/produtos.json no formato que a vitrine do site usa.
//
// Variáveis de ambiente (secrets do GitHub Actions):
//   ML_CLIENT_ID, ML_CLIENT_SECRET  obrigatórias (App ID e Secret Key do app no ML)
//   ML_REFRESH_TOKEN                opcional: só se o token de aplicativo não bastar
//
// Uso local:  node scripts/atualizar-produtos.mjs
//             node scripts/atualizar-produtos.mjs --testar-links  (só confere os links)

import { readFile, writeFile, appendFile } from 'node:fs/promises';

const API = 'https://api.mercadolibre.com';
const RAIZ = new URL('..', import.meta.url);
const LINKS = new URL('data/links.json', RAIZ);
const SAIDA = new URL('data/produtos.json', RAIZ);

const avisos = [];
const avisar = (msg) => { avisos.push(msg); console.warn(`! ${msg}`); };

/* ---------- Link -> código do anúncio ---------- */
function idDoLink(link) {
  const url = String(link).trim();
  // Página de produto do catálogo costuma trazer o anúncio escolhido no endereço.
  const doAnuncio = url.match(/(?:item_id[:=]|wid=)(MLB)-?(\d{6,})/i);
  if (doAnuncio) return `MLB${doAnuncio[2]}`;
  if (/\/p\/MLB\d+/i.test(url)) return null; // catálogo sem anúncio definido
  const direto = url.match(/\b(MLB)-?(\d{6,})/i);
  return direto ? `MLB${direto[2]}` : null;
}

/* ---------- Token ---------- */
async function pedirToken(params) {
  const r = await fetch(`${API}/oauth/token`, {
    method: 'POST',
    headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`token recusado (${r.status}): ${j.message || j.error || 'sem detalhe'}`);
  return j;
}

async function obterToken() {
  const { ML_CLIENT_ID: id, ML_CLIENT_SECRET: secret, ML_REFRESH_TOKEN: refresh } = process.env;
  if (!id || !secret) throw new Error('faltam ML_CLIENT_ID e ML_CLIENT_SECRET');
  if (refresh) {
    const j = await pedirToken({ grant_type: 'refresh_token', client_id: id, client_secret: secret, refresh_token: refresh });
    // O ML devolve um refresh token novo a cada uso: o workflow regrava o secret.
    if (j.refresh_token && process.env.RUNNER_TEMP) await writeFile(`${process.env.RUNNER_TEMP}/novo_refresh_token`, j.refresh_token);
    return j.access_token;
  }
  return (await pedirToken({ grant_type: 'client_credentials', client_id: id, client_secret: secret })).access_token;
}

/* ---------- API ---------- */
const pegar = async (caminho, token) => {
  const r = await fetch(`${API}${caminho}`, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' } });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    const e = new Error(`${caminho}: ${r.status} ${j.message || j.error || ''}`.trim());
    e.status = r.status;
    throw e;
  }
  return r.json();
};

const resumo = (texto, max = 180) => {
  const t = String(texto || '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const corte = t.slice(0, max);
  const ponto = corte.lastIndexOf('. ');
  return ponto > 80 ? corte.slice(0, ponto + 1) : `${corte.slice(0, corte.lastIndexOf(' '))}…`;
};

async function buscarProduto(id, extra, token) {
  const item = await pegar(`/items/${id}`, token);
  let preco = item.price;
  let original = item.original_price;
  // Preço promocional, quando o ML informa em separado.
  try {
    const sp = await pegar(`/items/${id}/sale_price?context=channel_marketplace`, token);
    if (sp?.amount) { preco = sp.amount; original = sp.regular_amount || original; }
  } catch { /* segue com o preço do anúncio */ }
  let descricao = '';
  try { descricao = (await pegar(`/items/${id}/description`, token)).plain_text; } catch { /* sem descrição */ }

  return {
    id,
    titulo: item.title,
    categoria: extra.categoria || 'Produtos',
    preco,
    preco_original: original && original > preco ? original : null,
    parcelas: extra.parcelas ?? null,
    estoque: item.status === 'active' ? item.available_quantity ?? null : 0,
    frete_gratis: Boolean(item.shipping?.free_shipping),
    fotos: (item.pictures || []).slice(0, 4).map((p) => p.secure_url || p.url).filter(Boolean),
    descricao: resumo(descricao),
    link: item.permalink || extra.link,
  };
}

/* ---------- Principal ---------- */
async function main() {
  const { produtos: entradas = [] } = JSON.parse(await readFile(LINKS, 'utf8'));
  const lista = entradas.map((e) => ({ ...e, id: idDoLink(e.link) }));
  lista.filter((e) => !e.id).forEach((e) => avisar(`não achei o código do anúncio neste link (é de catálogo /p/?): ${e.link}`));
  const validos = lista.filter((e) => e.id);

  if (process.argv.includes('--testar-links')) {
    validos.forEach((e) => console.log(`${e.id}  ${e.categoria || ''}  ${e.link}`));
    return;
  }
  if (!validos.length) { console.log('data/links.json está sem links: nada a fazer, a vitrine continua como está.'); return; }

  const token = await obterToken();
  const anterior = JSON.parse(await readFile(SAIDA, 'utf8').catch(() => '{}'));
  const antigos = new Map((anterior.ficticio ? [] : anterior.produtos || []).map((p) => [p.id, p]));

  const produtos = [];
  let falhas = 0;
  for (const e of validos) {
    try {
      produtos.push(await buscarProduto(e.id, e, token));
      console.log(`ok  ${e.id}`);
    } catch (err) {
      falhas++;
      if (antigos.has(e.id)) { produtos.push(antigos.get(e.id)); avisar(`${e.id}: ${err.message}. Mantive a versão anterior.`); }
      else avisar(`${e.id}: ${err.message}. Ficou fora da vitrine.`);
    }
  }
  if (falhas === validos.length) throw new Error('nenhum anúncio pôde ser lido; produtos.json não foi alterado');

  const dados = { atualizado_em: new Date().toISOString(), ficticio: false, produtos };
  await writeFile(SAIDA, `${JSON.stringify(dados, null, 2)}\n`);
  console.log(`\n${produtos.length} produto(s) gravados em data/produtos.json`);
}

main()
  .catch((err) => { avisar(err.message); process.exitCode = 1; })
  .finally(async () => {
    // Avisos aparecem no resumo da execução no GitHub.
    if (avisos.length && process.env.GITHUB_STEP_SUMMARY) {
      await appendFile(process.env.GITHUB_STEP_SUMMARY, `### Avisos da vitrine\n${avisos.map((a) => `- ${a}`).join('\n')}\n`);
    }
  });
