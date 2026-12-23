// Leitura e escrita de .xlsx no próprio aparelho, sem biblioteca externa.
// Um .xlsx é um .zip com arquivos XML. Aqui abrimos, lemos células e trocamos valores
// dentro do modelo original, preservando fórmulas, cores, listas e gráficos.

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const LIMITE = 80 * 1024 * 1024; // proteção contra arquivo malicioso ou gigante
const enc = new TextEncoder(), dec = new TextDecoder();

// ---------- zip ----------
export async function abrirZip(buffer) {
  const b = new Uint8Array(buffer), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let fim = b.length - 22;
  while (fim >= 0 && dv.getUint32(fim, true) !== 0x06054b50) fim--;
  if (fim < 0) throw new Error('zip');
  const n = dv.getUint16(fim + 10, true);
  let p = dv.getUint32(fim + 16, true), total = 0;
  const arquivos = new Map();
  for (let i = 0; i < n; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('zip');
    const metodo = dv.getUint16(p + 10, true), comp = dv.getUint32(p + 20, true), tam = dv.getUint32(p + 24, true);
    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true), nome = dec.decode(b.subarray(p + 46, p + 46 + nl));
    total += tam;
    if (total > LIMITE) throw new Error('grande');
    const ini = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    arquivos.set(nome, { metodo, tam, dados: b.subarray(ini, ini + comp) });
    p += 46 + nl + el + cl;
  }
  return arquivos;
}

async function passar(dados, fluxo) {
  return new Uint8Array(await new Response(new Blob([dados]).stream().pipeThrough(fluxo)).arrayBuffer());
}
function temFluxo(nome) {
  try { new globalThis[nome]('deflate-raw'); return true; } catch { return false; }
}
export async function lerArquivo(a) {
  if (a.metodo === 0) return a.dados;
  if (a.metodo !== 8) throw new Error('zip');
  return temFluxo('DecompressionStream') ? passar(a.dados, new DecompressionStream('deflate-raw')) : inflar(a.dados, a.tam);
}

// Descompactador de reserva para celulares sem DecompressionStream (iPhone antes do iOS 16.4).
export function inflar(src, tam) {
  const out = new Uint8Array(tam);
  let pos = 0, bit = 0, nb = 0, o = 0;
  const bits = n => {
    while (nb < n) { if (pos >= src.length) throw new Error('zip'); bit |= src[pos++] << nb; nb += 8; }
    const v = bit & ((1 << n) - 1); bit >>>= n; nb -= n; return v;
  };
  const arvore = lens => {
    const cont = new Uint16Array(16), ini = new Uint16Array(16), sim = new Uint16Array(lens.length);
    for (const l of lens) cont[l]++;
    cont[0] = 0;
    for (let i = 1; i < 16; i++) ini[i] = ini[i - 1] + cont[i - 1];
    lens.forEach((l, i) => { if (l) sim[ini[l]++] = i; });
    return { cont, sim };
  };
  const ler = t => {
    let cod = 0, prim = 0, idx = 0;
    for (let l = 1; l < 16; l++) {
      cod |= bits(1);
      const c = t.cont[l];
      if (cod - c < prim) return t.sim[idx + cod - prim];
      idx += c; prim = (prim + c) << 1; cod <<= 1;
    }
    throw new Error('zip');
  };
  const LB = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  const LE = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  const DB = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  const DE = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  let ultimo;
  do {
    ultimo = bits(1);
    const tipo = bits(2);
    if (tipo === 0) {
      bit = 0; nb = 0;
      const n = src[pos] | (src[pos + 1] << 8); pos += 4;
      out.set(src.subarray(pos, pos + n), o); o += n; pos += n;
      continue;
    }
    if (tipo === 3) throw new Error('zip');
    let lit, dist;
    if (tipo === 1) {
      lit = arvore(Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)));
      dist = arvore(new Array(30).fill(5));
    } else {
      const hl = bits(5) + 257, hd = bits(5) + 1, hc = bits(4) + 4, cl = new Array(19).fill(0);
      const ordem = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
      for (let i = 0; i < hc; i++) cl[ordem[i]] = bits(3);
      const t = arvore(cl), lens = [];
      while (lens.length < hl + hd) {
        const s = ler(t);
        if (s < 16) lens.push(s);
        else {
          const v = s === 16 ? lens[lens.length - 1] : 0;
          let r = s === 16 ? 3 + bits(2) : s === 17 ? 3 + bits(3) : 11 + bits(7);
          while (r--) lens.push(v);
        }
      }
      lit = arvore(lens.slice(0, hl)); dist = arvore(lens.slice(hl));
    }
    for (;;) {
      const s = ler(lit);
      if (s === 256) break;
      if (s < 256) { out[o++] = s; continue; }
      let n = LB[s - 257] + bits(LE[s - 257]);
      const ds = ler(dist), d = DB[ds] + bits(DE[ds]);
      while (n--) { out[o] = out[o - d]; o++; }
    }
  } while (!ultimo);
  return out;
}

const TAB = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc32 = b => { let c = ~0; for (let i = 0; i < b.length; i++) c = TAB[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };

export async function criarZip(arquivos) { // [[nome, texto | bytes]]
  const partes = [], central = [];
  let pos = 0;
  const comprime = temFluxo('CompressionStream');
  for (const [nome, cont] of arquivos) {
    const bruto = typeof cont === 'string' ? enc.encode(cont) : cont, nb = enc.encode(nome);
    const dados = comprime ? await passar(bruto, new CompressionStream('deflate-raw')) : bruto;
    const cab = new DataView(new ArrayBuffer(30));
    const comuns = (dv, o) => {
      dv.setUint16(o, 20, true); dv.setUint16(o + 2, 0x0800, true); dv.setUint16(o + 4, comprime ? 8 : 0, true);
      dv.setUint16(o + 6, 0, true); dv.setUint16(o + 8, 0x21, true);
      dv.setUint32(o + 10, crc32(bruto), true); dv.setUint32(o + 14, dados.length, true);
      dv.setUint32(o + 18, bruto.length, true); dv.setUint16(o + 22, nb.length, true);
    };
    cab.setUint32(0, 0x04034b50, true); comuns(cab, 4);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); comuns(c, 6); c.setUint32(42, pos, true);
    partes.push(cab, nb, dados); central.push(c, nb);
    pos += 30 + nb.length + dados.length;
  }
  const tc = central.reduce((t, x) => t + x.byteLength, 0), f = new DataView(new ArrayBuffer(22));
  f.setUint32(0, 0x06054b50, true); f.setUint16(8, arquivos.length, true); f.setUint16(10, arquivos.length, true);
  f.setUint32(12, tc, true); f.setUint32(16, pos, true);
  return new Blob([...partes, ...central, f], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

// ---------- células ----------
export const colNum = l => [...l].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0);
export function colLetra(n) { let s = ''; while (n > 0) { s = String.fromCharCode(65 + (n - 1) % 26) + s; n = Math.floor((n - 1) / 26); } return s; }
const partir = ref => { const m = /^([A-Z]+)(\d+)$/.exec(ref); return [m[1], Number(m[2])]; };

const lerXml = t => {
  const d = new DOMParser().parseFromString(t, 'application/xml');
  if (d.getElementsByTagName('parsererror').length) throw new Error('xml');
  return d;
};
const textoRico = el => [...el.getElementsByTagNameNS(NS, 't')].filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('');

export class Folha {
  constructor(xml, textos) {
    this.doc = lerXml(xml); this.textos = textos;
    this.corpo = this.doc.getElementsByTagNameNS(NS, 'sheetData')[0];
    this.linhas = new Map(); this.cels = new Map(); this.ultima = 0;
    let r = 0;
    for (const l of this.corpo.children) {
      r = Number(l.getAttribute('r')) || r + 1;
      this.linhas.set(r, l); this.ultima = Math.max(this.ultima, r);
      let c = 0;
      for (const x of l.children) {
        const ref = x.getAttribute('r');
        c = ref ? colNum(partir(ref)[0]) : c + 1;
        this.cels.set(colLetra(c) + r, x);
      }
    }
  }
  // Valor da célula: número, texto ou null.
  valor(ref) {
    const c = this.cels.get(ref);
    if (!c) return null;
    const t = c.getAttribute('t'), filho = n => [...c.children].find(x => x.localName === n);
    if (t === 'inlineStr') return filho('is') ? textoRico(filho('is')).trim() || null : null;
    const v = filho('v')?.textContent ?? '';
    if (v === '') return null;
    if (t === 's') return (this.textos[Number(v)] ?? '').trim() || null;
    if (t === 'str' || t === 'e') return v.trim() || null;
    return Number(v);
  }
  cel(ref) {
    let c = this.cels.get(ref);
    if (c) return c;
    const [col, r] = partir(ref);
    let l = this.linhas.get(r);
    if (!l) {
      l = this.doc.createElementNS(NS, 'row'); l.setAttribute('r', r);
      const depois = [...this.linhas.keys()].filter(k => k > r).sort((a, b) => a - b)[0];
      this.corpo.insertBefore(l, depois ? this.linhas.get(depois) : null);
      this.linhas.set(r, l);
    }
    c = this.doc.createElementNS(NS, 'c'); c.setAttribute('r', ref);
    const prox = [...l.children].find(x => colNum(partir(x.getAttribute('r'))[0]) > colNum(col));
    l.insertBefore(c, prox || null); this.cels.set(ref, c);
    return c;
  }
  // Campo de entrada: troca o conteúdo e mantém o estilo.
  por(ref, valor) {
    const vazio = valor === null || valor === undefined || valor === '';
    if (vazio && !this.cels.has(ref)) return;
    const c = this.cel(ref);
    c.removeAttribute('t'); c.replaceChildren();
    if (vazio) return;
    if (typeof valor === 'number') { this.#v(c, valor); return; }
    c.setAttribute('t', 'inlineStr');
    const is = this.doc.createElementNS(NS, 'is'), t = this.doc.createElementNS(NS, 't');
    t.setAttribute('xml:space', 'preserve'); t.textContent = limpar(valor);
    is.append(t); c.append(is);
  }
  // Campo calculado: mantém a fórmula e grava o resultado, para quem abre sem recalcular.
  calculado(ref, valor) {
    const c = this.cels.get(ref);
    if (!c) return;
    [...c.children].filter(x => x.localName !== 'f').forEach(x => x.remove());
    if (typeof valor === 'number') { c.removeAttribute('t'); this.#v(c, valor); }
    else { c.setAttribute('t', 'str'); this.#v(c, limpar(valor ?? '')); }
  }
  formula(ref, f) { const e = [...this.cel(ref).children].find(x => x.localName === 'f'); if (e) e.textContent = f; }
  #v(c, valor) { const v = this.doc.createElementNS(NS, 'v'); v.textContent = String(valor); c.append(v); }
  texto() { return CAB + new XMLSerializer().serializeToString(this.doc.documentElement); }
}
export const CAB = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
// Caracteres de controle deixam o arquivo inválido para o Excel.
export const limpar = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');
export const escXml = s => limpar(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export class Livro {
  static async abrir(buffer) {
    const l = new Livro();
    l.zip = await abrirZip(buffer);
    const ler = async n => (l.zip.has(n) ? dec.decode(await lerArquivo(l.zip.get(n))) : null);
    l.ler = ler;
    const wb = await ler('xl/workbook.xml'), rels = await ler('xl/_rels/workbook.xml.rels');
    if (!wb || !rels) throw new Error('xlsx');
    const alvo = new Map([...lerXml(rels).getElementsByTagName('Relationship')].map(r => [r.getAttribute('Id'), r.getAttribute('Target')]));
    const dwb = lerXml(wb);
    l.wb = wb;
    l.base1904 = ['1', 'true'].includes(dwb.getElementsByTagNameNS(NS, 'workbookPr')[0]?.getAttribute('date1904'));
    l.abas = [...dwb.getElementsByTagNameNS(NS, 'sheet')].map(s => {
      const id = s.getAttribute('r:id') || s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      const t = alvo.get(id) || '';
      return { nome: s.getAttribute('name'), caminho: t.startsWith('/') ? t.slice(1) : 'xl/' + t };
    });
    const ss = await ler('xl/sharedStrings.xml');
    l.textos = ss ? [...lerXml(ss).getElementsByTagNameNS(NS, 'si')].map(textoRico) : [];
    l.folhas = new Map();
    return l;
  }
  async folha(nome) {
    const a = this.abas.find(x => x.nome.trim().toLowerCase() === nome.toLowerCase());
    if (!a) return null;
    if (!this.folhas.has(a.caminho)) this.folhas.set(a.caminho, new Folha(await this.ler(a.caminho), this.textos));
    return this.folhas.get(a.caminho);
  }
  async salvar() {
    const saida = [];
    for (const [nome, a] of this.zip) {
      if (nome.endsWith('/')) continue;
      if (this.folhas.has(nome)) saida.push([nome, this.folhas.get(nome).texto()]);
      // Pede ao Excel para recalcular tudo ao abrir.
      else if (nome === 'xl/workbook.xml') saida.push([nome, this.wb.replace(/<calcPr [^>]*\/>/, '<calcPr calcId="191029" fullCalcOnLoad="1"/>')]);
      else saida.push([nome, await lerArquivo(a)]);
    }
    return criarZip(saida);
  }
}
