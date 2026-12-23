// Peças de tela: textos seguros, janelas, avisos e formulários.
import { lerNumero, dataValida } from './regras.js';

export class Html { constructor(s) { this.s = s; } }
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const txt = v => (v === null || v === undefined || v === false ? '' : Array.isArray(v) ? v.map(txt).join('') : v instanceof Html ? v.s : esc(v));
// Tudo que entra em h`...` é escapado: nome de item nunca vira código.
export const h = (p, ...v) => new Html(p.reduce((a, s, i) => a + s + (i < v.length ? txt(v[i]) : ''), ''));
export const por = (el, html) => { el.innerHTML = html.s; };

export const num = n => (n === null || n === undefined ? '' : Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 3 }));
export const rs = n => 'R$ ' + Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const br = d => (d ? d.split('-').reverse().join('/') : '');
export const plural = (n, um, varios) => `${num(n)} ${n === 1 ? um : varios}`;

let tempo;
export function aviso(texto) {
  const a = document.getElementById('aviso');
  a.textContent = texto; a.classList.add('ver');
  // Uma janela aberta cobre a página: o aviso precisa ir para dentro dela.
  const d = [...document.querySelectorAll('dialog[open]')].pop();
  (d || document.body).append(a);
  clearTimeout(tempo); tempo = setTimeout(() => a.classList.remove('ver'), 4500);
}

export function janela(titulo, corpo) {
  const d = document.createElement('dialog'), id = 't' + Math.random().toString(36).slice(2);
  d.setAttribute('aria-labelledby', id);
  por(d, h`<div class="jan"><div class="jtop"><h2 id="${id}" tabindex="-1" autofocus>${titulo}</h2><button type="button" class="fechar" aria-label="Fechar">✕</button></div><div class="jcorpo">${corpo}</div></div>`);
  document.body.append(d);
  d.querySelector('.fechar').onclick = () => d.close();
  d.addEventListener('close', () => { document.body.append(document.getElementById('aviso')); d.remove(); });
  d.showModal();
  return d;
}

export function perguntar(titulo, texto, sim = 'Sim', nao = 'Cancelar', perigo = false) {
  return new Promise(ok => {
    const d = janela(titulo, h`<p>${texto}</p><div class="bots"><button type="button" class="bt ${perigo ? 'perigo' : ''}" data-r="1">${sim}</button><button type="button" class="bt sec" data-r="0">${nao}</button></div>`);
    let r = false;
    d.querySelectorAll('[data-r]').forEach(b => { b.onclick = () => { r = b.dataset.r === '1'; d.close(); }; });
    d.addEventListener('close', () => ok(r));
  });
}

const paraCampo = (c, v) => (v === null || v === undefined ? '' : c.t === 'num' ? String(v).replace('.', ',') : v);
const opcoes = c => (c.op || []).map(o => (Array.isArray(o) ? o : [o, o]));

function campo(c, k) {
  const id = `f${k}_${c.n}`, v = paraCampo(c, c.v), aj = c.ajuda ? h`<small id="${id}a">${c.ajuda}</small>` : '';
  const comum = h`id="${id}" name="${c.n}" aria-describedby="${id}e${c.ajuda ? ` ${id}a` : ''}"`;
  if (c.t === 'botoes') return h`<fieldset class="campo" data-c="${c.n}"><legend>${c.r}</legend><div class="seg">${opcoes(c).map(([x, r]) =>
    h`<label><input type="radio" name="${c.n}" value="${x}" ${x === c.v ? 'checked' : ''}><span>${r}</span></label>`)}</div>${aj}<em class="erro" id="${id}e" role="alert"></em></fieldset>`;
  let e;
  if (c.t === 'lista') e = h`<select ${comum}><option value="">Escolha…</option>${opcoes(c).map(([x, r]) => h`<option value="${x}" ${x === c.v ? 'selected' : ''}>${r}</option>`)}</select>`;
  else e = h`<input ${comum} type="${c.t === 'data' ? 'date' : c.t === 'senha' ? 'password' : 'text'}" ${c.t === 'num' ? new Html('inputmode="decimal"') : ''} ${c.t === 'data' ? new Html('min="2000-01-01" max="2099-12-31"') : ''} maxlength="${c.max || 120}" autocomplete="${c.auto || 'off'}" value="${v}" placeholder="${c.dica || ''}">`;
  return h`<div class="campo" data-c="${c.n}"><label for="${id}">${c.r}${c.vazio ? h` <i>(se quiser)</i>` : ''}</label>${e}${aj}<em class="erro" id="${id}e" role="alert"></em></div>`;
}

let nForm = 0;
/* def: { campos:[{n,r,t,v,op,ajuda,vazio,positivo,mais}], botao, previa(v), aoMudar(nome,v,por), salvar(v), apagar } */
export function formulario(el, def) {
  const k = ++nForm, mais = def.campos.filter(c => c.mais);
  por(el, h`<form novalidate>${def.campos.filter(c => !c.mais).map(c => campo(c, k))}${mais.length ? h`<details><summary>Mais detalhes</summary>${mais.map(c => campo(c, k))}</details>` : ''}
    <div class="previa" aria-live="polite"></div><p class="erro geral" role="alert"></p>
    <div class="bots">${def.botao === false ? '' : h`<button class="bt">${def.botao || 'Salvar'}</button>`}${def.apagar ? h`<button type="button" class="bt sec apagar">Apagar</button>` : ''}</div></form>`);
  const f = el.querySelector('form'), mexidos = new Set();
  // namedItem: um campo chamado «item» se confunde com o método elements.item().
  const el1 = n => f.elements.namedItem(n);
  const cru = n => { const e = el1(n); return (e?.value ?? '').trim(); };
  const valores = () => Object.fromEntries(def.campos.map(c => {
    const x = cru(c.n);
    return [c.n, c.t === 'num' ? lerNumero(x) : c.t === 'data' ? x || null : c.t === 'senha' ? el1(c.n).value : x];
  }));
  const erro = (n, m) => {
    const cx = f.querySelector(`[data-c="${n}"]`);
    cx.querySelector('.erro').textContent = m || '';
    cx.querySelectorAll('input,select').forEach(i => (m ? i.setAttribute('aria-invalid', 'true') : i.removeAttribute('aria-invalid')));
  };
  const definir = (n, v) => { if (!mexidos.has(n)) el1(n).value = paraCampo(def.campos.find(c => c.n === n), v); };
  const previa = () => { if (def.previa) por(f.querySelector('.previa'), def.previa(valores()) || h``); };
  f.addEventListener('input', e => {
    const n = e.target.name; mexidos.add(n); erro(n, '');
    f.querySelector('.geral').textContent = '';
    def.aoMudar?.(n, valores(), definir); previa();
  });
  previa();
  let ocupado = false;
  f.addEventListener('submit', async e => {
    e.preventDefault();
    if (ocupado) return;
    const v = valores(); let primeiro = null;
    for (const c of def.campos) {
      let m = '';
      const x = v[c.n];
      if (c.t === 'num' && Number.isNaN(x)) m = 'Digite só números. Exemplo: 2,5';
      else if (c.t === 'num' && x !== null && x < 0) m = 'Use um número maior que zero.';
      else if (c.t === 'data' && el1(c.n).validity?.badInput) m = 'Data incompleta. Use dia, mês e ano.';
      else if ((x === null || x === '') && !c.vazio) m = c.t === 'lista' || c.t === 'botoes' ? 'Escolha uma opção.' : 'Falta preencher aqui.';
      else if (c.positivo && x === 0) m = 'Use um número maior que zero.';
      else if (c.t === 'data' && x && !dataValida(x)) m = 'Data inválida. Use dia, mês e ano.';
      erro(c.n, m);
      if (m && !primeiro) primeiro = c.n;
    }
    if (primeiro) {
      const a = f.querySelector(`[data-c="${primeiro}"]`);
      a.closest('details')?.setAttribute('open', '');
      a.querySelector('input,select').focus();
      return;
    }
    ocupado = true; f.classList.add('ocupado');
    try {
      const m = await def.salvar(v);
      if (typeof m === 'string') f.querySelector('.geral').textContent = m;
    } catch (x) {
      console.error(x);
      f.querySelector('.geral').textContent = 'Não consegui salvar. Veja se o celular tem espaço livre e tente de novo.';
    } finally { ocupado = false; f.classList.remove('ocupado'); }
  });
  if (def.apagar) f.querySelector('.apagar').onclick = () => def.apagar();
  return f;
}

export function janelaForm(titulo, def, antes = h``) {
  const d = janela(titulo, h`${antes}<div class="fx"></div>`);
  formulario(d.querySelector('.fx'), {
    ...def,
    salvar: async v => { const m = await def.salvar(v); if (typeof m !== 'string' && m !== false) d.close(); return m; },
    apagar: def.apagar && (async () => { if (await def.apagar()) d.close(); }),
  });
  return d;
}

// Depois de gerar: compartilhar pelo celular ou salvar.
export function arquivoPronto(blob, nome) {
  const arq = new File([blob], nome, { type: blob.type }), pode = !!navigator.canShare?.({ files: [arq] });
  return new Promise(ok => {
    let feito = false;
    const d = janela('Arquivo pronto', h`<p class="arq">${nome}</p><div class="bots">
      ${pode ? h`<button type="button" class="bt" data-s="c">Compartilhar (WhatsApp, e-mail)</button>` : ''}
      <button type="button" class="bt ${pode ? 'sec' : ''}" data-s="s">Salvar no aparelho</button></div>
      <p class="nota">${pode ? '' : 'Para mandar no WhatsApp: salve, abra a conversa, toque no clipe, em Documento, e escolha este arquivo.'}</p>`);
    const nota = d.querySelector('.nota');
    d.querySelector('[data-s="s"]').onclick = () => {
      const a = document.createElement('a'), u = URL.createObjectURL(blob);
      a.href = u; a.download = nome; a.click(); setTimeout(() => URL.revokeObjectURL(u), 60000);
      feito = true; nota.textContent = 'Arquivo salvo. Procure na pasta Downloads do aparelho.';
    };
    const c = d.querySelector('[data-s="c"]');
    if (c) c.onclick = async () => {
      try { await navigator.share({ files: [arq], title: nome }); feito = true; d.close(); } catch (e) {
        if (e.name !== 'AbortError') nota.textContent = 'Este celular não deixa compartilhar direto. Toque em «Salvar no aparelho» e depois envie pelo clipe do WhatsApp, em Documento.';
      }
    };
    d.addEventListener('close', () => ok(feito));
  });
}
