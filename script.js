const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const WHATS = '5545991382074';
const wa = (msg) => `https://wa.me/${WHATS}?text=${encodeURIComponent(msg)}`;

/* ---------- Navegação, trilha de progresso e botão fixo ---------- */
{
  const nav = $('.nav');
  const hero = $('.hero');
  const float = $('.float');
  const foot = $('.foot');
  const trail = $('.trail');
  let ticking = false;
  const paint = () => {
    ticking = false;
    const past = hero.getBoundingClientRect().bottom < 80;
    nav.classList.toggle('is-solid', past);
    float.classList.toggle('is-on', past && foot.getBoundingClientRect().top > innerHeight);
    const max = document.documentElement.scrollHeight - innerHeight;
    const p = max > 0 ? Math.min(1, scrollY / max) : 0;
    nav.style.setProperty('--x', `${Math.round(p * (trail.clientWidth - 34))}px`);
  };
  const request = () => { if (!ticking) { ticking = true; requestAnimationFrame(paint); } };
  addEventListener('scroll', request, { passive: true });
  addEventListener('resize', request);
  paint();
}

/* ---------- Entradas ---------- */
const seen = new IntersectionObserver((entries) => {
  entries.forEach((e) => {
    if (!e.isIntersecting) return;
    e.target.classList.add('is-in');
    seen.unobserve(e.target);
  });
}, { rootMargin: '0px 0px -10% 0px' });
$$('.reveal, .score').forEach((el) => seen.observe(el));
{
  // Um elemento com clip-path fechado não conta como visível: observa o pai.
  const veil = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      $$(':scope > .unveil', e.target).forEach((el) => el.classList.add('is-in'));
      veil.unobserve(e.target);
    });
  }, { rootMargin: '0px 0px -12% 0px' });
  // O lazy nativo só baixaria a foto com a cortina já abrindo: antecipa.
  const near = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      $$(':scope > .unveil', e.target).forEach((el) => { el.loading = 'eager'; });
      near.unobserve(e.target);
    });
  }, { rootMargin: '900px 0px' });
  new Set($$('.unveil').map((el) => el.parentElement)).forEach((el) => { veil.observe(el); near.observe(el); });
}

/* ---------- Vitrine (lê data/produtos.json) ----------
   Preenchido à mão por enquanto. Com links em data/links.json, o
   GitHub Actions gera o mesmo arquivo a partir do Mercado Livre. */
{
  const grid = $('.grid');
  const chips = $('.chips');
  const note = $('.shop__note');
  const tpl = $('#card');
  const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

  const card = (p) => {
    const li = tpl.content.firstElementChild.cloneNode(true);
    li.dataset.cat = p.categoria;
    const img = $('img', li);
    img.src = p.fotos[0] || 'assets/favicon.svg';
    img.alt = p.titulo;
    $('.plate', li).textContent = p.categoria;
    $('.card__title', li).textContent = p.titulo;
    $('.card__desc', li).textContent = p.descricao;
    $('.card__price b', li).textContent = brl.format(p.preco);
    const parcel = p.parcelas > 1 ? `em até ${p.parcelas}x de ${brl.format(p.preco / p.parcelas)}` : '';
    $('.card__price span', li).textContent = [parcel, p.frete_gratis ? 'frete grátis' : ''].filter(Boolean).join(' · ');
    if (p.preco_original && p.preco_original > p.preco) {
      const s = $('.card__price s', li);
      s.textContent = brl.format(p.preco_original);
      s.hidden = false;
      const off = $('.card__off', li);
      off.textContent = `-${Math.round((1 - p.preco / p.preco_original) * 100)}%`;
      off.hidden = false;
    }
    $('.btn', li).href = p.link;
    // Enquanto não há link do anúncio, o botão leva à loja: o texto precisa dizer isso.
    if (p.link.includes('/_CustId_')) $('.btn', li).firstChild.textContent = 'Ver na loja do Mercado Livre';
    $('.card__ask', li).href = wa(`Olá! Vi no site da Fabikes: ${p.titulo}. Pode me ajudar?`);
    $('.card__ask', li).setAttribute('aria-label', `Tirar dúvida sobre ${p.titulo} no WhatsApp`);
    return li;
  };

  const filter = (btn) => {
    $$('button', chips).forEach((b) => b.setAttribute('aria-pressed', b === btn));
    const cat = btn.dataset.cat;
    $$('.card', grid).forEach((c) => { c.hidden = cat !== 'Todos' && c.dataset.cat !== cat; });
  };

  fetch('data/produtos.json', { cache: 'no-cache' })
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then((data) => {
      const list = data.produtos.filter((p) => p.estoque !== 0);
      grid.append(...list.map(card));
      ['Todos', ...new Set(list.map((p) => p.categoria))].forEach((cat, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = cat;
        b.dataset.cat = cat;
        b.setAttribute('aria-pressed', i === 0);
        b.onclick = () => filter(b);
        chips.append(b);
      });
      if (data.ficticio) { note.textContent = 'Produtos de exemplo. Em breve, a vitrine mostra os anúncios reais da loja no Mercado Livre.'; note.hidden = false; }
    })
    .catch(() => {
      note.innerHTML = '';
      note.append('Não conseguimos carregar a vitrine agora. ');
      const a = document.createElement('a');
      a.href = wa('Olá! Vim pelo site da Fabikes e quero ver as bikes disponíveis.');
      a.target = '_blank';
      a.rel = 'noopener';
      a.className = 'link';
      a.textContent = 'Peça a lista pelo WhatsApp';
      note.append(a);
      note.hidden = false;
    });
}

/* ---------- Aberto agora (horário de Cascavel) ---------- */
{
  const el = $('.open');
  const update = () => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map((p) => [p.type, p.value]));
    const t = Number(parts.hour) * 60 + Number(parts.minute);
    const open = !['Sat', 'Sun'].includes(parts.weekday) && t >= 480 && t < 1080;
    el.textContent = open ? 'Aberta agora' : 'Fechada agora';
    el.classList.toggle('is-open', open);
    el.hidden = false;
  };
  update();
  setInterval(update, 60000);
}
