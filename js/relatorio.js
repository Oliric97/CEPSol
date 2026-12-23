// Relatório do período em PDF, montado no aparelho (fonte Helvetica, folha A4).
import * as R from './regras.js';
import { textoVence } from './planilha.js';

// Larguras da Helvetica para os caracteres 32 a 126 (milésimos do tamanho da letra).
const LARG = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const largura = (t, tam) => [...t.normalize('NFD').replace(/[\u0300-\u036f]/g, '')].reduce((n, c) => n + (LARG[c.charCodeAt(0) - 32] ?? 556), 0) * tam / 1000;
const pdfTexto = t => '(' + [...t.normalize('NFC').replace(/[–—]/g, '-')].map(c => {
  const n = c.codePointAt(0);
  return n > 255 || n < 32 ? '?' : n > 126 ? '\\' + n.toString(8).padStart(3, '0') : '()\\'.includes(c) ? '\\' + c : c;
}).join('') + ')';

class Pdf {
  constructor(rodape) { this.pags = []; this.rodape = rodape; this.nova(); }
  nova() { this.ops = []; this.pags.push(this.ops); this.y = 790; }
  cabe(h) { if (this.y - h < 55) this.nova(); }
  retangulo(x, y, w, h, cor) { this.ops.push(`${cor} rg ${x} ${y} ${w} ${h} re f`); }
  texto(t, x, { tam = 10, negrito = false, cor = '0.11 0.17 0.13', direita = false, max = 0, y = this.y } = {}) {
    let s = String(t ?? '');
    if (max && largura(s, tam) > max) { while (s && largura(s + '...', tam) > max) s = s.slice(0, -1); s += '...'; }
    const px = direita ? x - largura(s, tam) * (negrito ? 1.06 : 1) : x;
    this.ops.push(`BT ${cor} rg /F${negrito ? 2 : 1} ${tam} Tf ${px.toFixed(1)} ${y.toFixed(1)} Td ${pdfTexto(s)} Tj ET`);
  }
  titulo(t) { this.cabe(60); this.y -= 26; this.texto(t, 45, { tam: 13, negrito: true, cor: '0.75 0.22 0.17' }); this.y -= 8; }
  tabela(cols, linhas, vazio) {
    const cabec = () => {
      this.y -= 16; this.retangulo(45, this.y - 4, 505, 16, '0.93 0.95 0.94');
      cols.forEach(c => this.texto(c.t, c.d ? c.x + c.w : c.x, { tam: 9, negrito: true, direita: c.d }));
    };
    cabec();
    if (!linhas.length) { this.y -= 16; this.texto(vazio, 50, { tam: 9.5 }); return; }
    for (const l of linhas) {
      if (this.y - 15 < 55) { this.nova(); cabec(); }
      this.y -= 15;
      l.forEach((v, i) => { const c = cols[i]; this.texto(v, c.d ? c.x + c.w : c.x, { tam: 9.5, direita: c.d, max: c.w }); });
    }
  }
  blob() {
    const obj = [], add = s => obj.push(s), n = this.pags.length;
    add('<</Type/Catalog/Pages 2 0 R>>');
    add(`<</Type/Pages/Count ${n}/Kids[${this.pags.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}]>>`);
    add('<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>');
    add('<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>');
    this.pags.forEach((ops, i) => {
      this.ops = ops;
      this.texto(this.rodape, 45, { tam: 8, y: 30, cor: '0.34 0.42 0.36' });
      this.texto(`Página ${i + 1} de ${n}`, 550, { tam: 8, y: 30, cor: '0.34 0.42 0.36', direita: true });
      const c = ops.join('\n');
      add(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R/F2 4 0 R>>>>/Contents ${6 + i * 2} 0 R>>`);
      add(`<</Length ${c.length}>>\nstream\n${c}\nendstream`);
    });
    let s = '%PDF-1.4\n'; const pos = [];
    obj.forEach((o, i) => { pos.push(s.length); s += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const x = s.length;
    s += `xref\n0 ${obj.length + 1}\n0000000000 65535 f \n${pos.map(p => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${obj.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`;
    return new Blob([s], { type: 'application/pdf' }); // só ASCII: 1 caractere = 1 byte
  }
}

export function relatorioPdf(g, calc, periodo) {
  const br = d => (d ? d.split('-').reverse().join('/') : '');
  const num = n => (n === null || n === undefined ? '' : n.toLocaleString('pt-BR', { maximumFractionDigits: 3 }));
  const rs = n => 'R$ ' + n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const p = new Pdf(`ProdSol - Cesol Sertão São Francisco / Adesba - gerado em ${br(calc.hoje)}`);
  p.retangulo(0, 772, 595, 70, '0.753 0.224 0.169');
  p.texto(g.nome, 45, { tam: 18, negrito: true, cor: '1 1 1', y: 808, max: 505 });
  p.texto(`Relatório de ${br(periodo.ini)} a ${br(periodo.fim)}`, 45, { tam: 11, cor: '1 1 1', y: 788 });
  p.y = 772;
  const v = R.vendasNoPeriodo(g, periodo.ini, periodo.fim), dentro = d => d >= periodo.ini && d <= periodo.fim;

  p.titulo('Resumo');
  const linhas = [['Vendido no período', rs(v.total)], ['Unidades vendidas', num(v.quantidade)], ['A receber (fiado), total em aberto', rs(calc.aReceber)],
    ['Itens para repor', num(calc.repor)], ['Itens em atenção', num(calc.emAtencao)], ['Pedidos a entregar', num(calc.aEntregar)], ['Pedidos atrasados', num(calc.atrasados)]];
  for (const [a, b] of linhas) { p.y -= 15; p.texto(a, 50); p.texto(b, 550, { negrito: true, direita: true }); }

  p.titulo('Vendas por canal');
  p.tabela([{ t: 'Canal', x: 50, w: 290 }, { t: 'Quantidade', x: 350, w: 80, d: 1 }, { t: 'Valor', x: 440, w: 105, d: 1 }],
    v.canais.filter(c => c.quantidade || c.valor).map(c => [c.canal, num(c.quantidade), rs(c.valor)]), 'Nenhuma venda no período.');

  p.titulo('Situação do estoque hoje');
  p.tabela([{ t: 'Item', x: 50, w: 175 }, { t: 'Saldo', x: 228, w: 70, d: 1 }, { t: 'Mínimo', x: 303, w: 55, d: 1 }, { t: 'Situação', x: 370, w: 70 }, { t: 'O que fazer', x: 443, w: 107 }],
    calc.itens.map(i => [i.nome, `${num(i.saldo)} ${i.unidade}`, num(i.minimo), i.status, i.acao]), 'Nenhum item cadastrado.');

  if (g.modo === 'completo') {
    p.titulo('Produção no período');
    p.tabela([{ t: 'Data', x: 50, w: 60 }, { t: 'Produto', x: 115, w: 200 }, { t: 'Lote', x: 320, w: 90 }, { t: 'Produzido', x: 410, w: 65, d: 1 }, { t: 'Perdas', x: 485, w: 60, d: 1 }],
      g.producao.filter(l => dentro(l.data)).map(l => [br(l.data), l.produto, l.lote, num(l.quantidade), num(l.perdas)]), 'Nenhuma produção no período.');
    p.titulo('Lotes vencidos ou perto de vencer');
    p.tabela([{ t: 'Produto', x: 50, w: 190 }, { t: 'Lote', x: 245, w: 90 }, { t: 'Restante', x: 335, w: 60, d: 1 }, { t: 'Validade', x: 410, w: 135 }],
      calc.lotesAlerta.map(l => [l.produto, l.lote, num(l.restante), textoVence(l.dias)]), 'Nenhum lote vencido ou perto de vencer.');
  }
  p.titulo('Pedidos em aberto');
  p.tabela([{ t: 'Nº', x: 50, w: 30 }, { t: 'Cliente', x: 85, w: 140 }, { t: 'Produto', x: 230, w: 120 }, { t: 'Qtd', x: 352, w: 38, d: 1 }, { t: 'Entrega', x: 400, w: 58 }, { t: 'Situação', x: 462, w: 88 }],
    calc.pedidos.filter(x => x.situacao !== 'Concluído').map(x => [x.numero, x.cliente, x.produto, num(x.quantidade), br(x.entrega), x.situacao]), 'Nenhum pedido em aberto.');
  return p.blob();
}
