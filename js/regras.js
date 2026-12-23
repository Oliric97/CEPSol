// Regras de cálculo da planilha (seções 6 e 15 do briefing). Sem tela e sem banco: só contas.
// Os dados ficam sempre no vocabulário do modo Completo; o Lite é uma visão mais simples deles.
// Por isso trocar de modo nunca muda o saldo.

export const COMPRA_A_VISTA = 'Loja Cesol (compra à vista)';
export const FIADO = 'A receber (fiado)';
export const PRODUTO = 'Produto acabado';
export const CONSIGNACAO = 'Consignação (Empório/feira)';
export const AJUSTE = 'Ajuste de contagem';
export const LIMITES = { itens: 100, receitas: 296, movimentos: 996, producao: 996, vendas: 996, pedidos: 496 };

// Mesma ordem da aba LISTAS. O 2º canal é o de consignação.
export const listasPadrao = () => ({
  categorias: ['Insumo', 'Embalagem', 'Rótulo', PRODUTO],
  tipos: ['Entrada', 'Saída'],
  motivos: ['Compra', 'Fundo Rotativo Solidário', 'Doação recebida', 'Devolução (Empório/feira)',
    'Perda/vencimento', 'Doação', AJUSTE, CONSIGNACAO],
  canais: ['Mercado convencional', 'Loja Cesol (Empório Meu Sertão)', 'Feiras e eventos',
    'Vendas diretas pelo empreendimento', 'Mercado institucional (PAA/PNAE)', COMPRA_A_VISTA,
    'Vendas entre Centros Públicos'],
  pagamentos: ['Dinheiro', 'PIX', 'Cartão', FIADO],
  unidades: ['un', 'kg', 'g', 'L', 'mL', 'pct', 'cx'],
});

export const CANAIS_LITE = [
  ['Feira ou evento', 'Feiras e eventos'],
  ['Loja Cesol', COMPRA_A_VISTA],
  ['Venda direta', 'Vendas diretas pelo empreendimento'],
  ['Mercado ou programa (PAA/PNAE)', 'Mercado institucional (PAA/PNAE)'],
];

export const norm = s => String(s ?? '').normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase();
export const semAcento = s => norm(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
// Tira o "ruído" das contas com decimais (0,1 + 0,2), como o Excel faz.
export const arred = x => Math.round((x + Number.EPSILON) * 1e6) / 1e6;

export function canalLite(canal) {
  const direto = CANAIS_LITE.find(([, c]) => norm(c) === norm(canal));
  if (direto) return direto[0];
  const c = semAcento(canal);
  if (c.includes('loja cesol')) return 'Loja Cesol';
  if (c.includes('feira')) return 'Feira ou evento';
  if (c.includes('mercado')) return 'Mercado ou programa (PAA/PNAE)';
  return 'Venda direta';
}
export const categoriaLite = c => (c === PRODUTO ? 'Produto' : c);

// ---------- datas (texto AAAA-MM-DD, sem fuso) ----------
const DIA = 86400000;
const utc = iso => Date.parse(iso + 'T00:00:00Z');
export const isoDe = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const hojeISO = () => isoDe(new Date());
export const somaDias = (iso, n) => new Date(utc(iso) + Math.round(n) * DIA).toISOString().slice(0, 10);
export const difDias = (a, b) => Math.round((utc(a) - utc(b)) / DIA);
export const serialParaISO = n => new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * DIA).toISOString().slice(0, 10);
export const isoParaSerial = iso => Math.round((utc(iso) - Date.UTC(1899, 11, 30)) / DIA);
export function mesDe(iso, delta = 0) {
  const [a, m] = iso.split('-').map(Number);
  return {
    ini: new Date(Date.UTC(a, m - 1 + delta, 1)).toISOString().slice(0, 10),
    fim: new Date(Date.UTC(a, m + delta, 0)).toISOString().slice(0, 10),
  };
}
export function dataValida(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return false;
  const t = utc(iso);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === iso && iso >= '2000-01-01' && iso <= '2099-12-31';
}

// ---------- cálculo geral ----------
export function statusItem(saldo, minimo, margem, modo) {
  if (modo === 'lite' && (minimo === null || minimo === undefined)) return 'SEM MÍNIMO';
  const min = minimo || 0;
  if (saldo <= min) return 'REPOR';
  return saldo <= arred(min * (1 + margem)) ? 'ATENÇÃO' : 'OK';
}
export const acaoItem = (status, categoria) =>
  status === 'REPOR' ? (categoria === PRODUTO ? 'Produzir agora' : 'Comprar agora')
    : status === 'ATENÇÃO' ? 'Programar reposição' : '';

export function situacaoPedido(p, hoje) {
  if (p.entregue === 'Sim') return p.pago === 'Sim' ? 'Concluído' : 'Falta receber';
  if (p.entrega && p.entrega < hoje) return 'ATRASADO';
  if (p.entrega && difDias(p.entrega, hoje) <= 2) return 'Entrega próxima';
  return 'Em andamento';
}

export function calcular(g, hoje = hojeISO()) {
  const margem = g.modo === 'lite' ? 0.5 : g.params.margem;
  const canalConsig = norm(g.listas.canais[1]);
  const novo = () => ({ entradas: 0, saidas: 0, bruto: 0, liquido: 0, consumido: 0, vendido: 0 });
  const soma = new Map();
  const de = nome => { const k = norm(nome); if (!soma.has(k)) soma.set(k, novo()); return soma.get(k); };

  for (const m of g.movimentos) de(m.item)[m.tipo === 'Entrada' ? 'entradas' : 'saidas'] += m.quantidade;
  for (const l of g.producao) { const s = de(l.produto); s.bruto += l.quantidade; s.liquido += l.quantidade - (l.perdas || 0); }
  for (const r of g.receitas) de(r.item).consumido += r.quantidade * de(r.produto).bruto;
  for (const v of g.vendas) if (norm(v.canal) !== canalConsig) de(v.produto).vendido += v.quantidade;

  const itens = g.itens.map(i => {
    const s = de(i.nome);
    const saldo = arred(s.entradas - s.saidas + s.liquido - s.consumido - s.vendido);
    const status = statusItem(saldo, i.minimo, margem, g.modo);
    return {
      ...i, entradas: arred(s.entradas), saidas: arred(s.saidas), produzido: arred(s.liquido),
      consumido: arred(s.consumido), vendido: arred(s.vendido), saldo, status, acao: acaoItem(status, i.categoria),
    };
  });
  const porNome = new Map(itens.map(i => [norm(i.nome), i]));
  const saldoDe = nome => porNome.get(norm(nome))?.saldo ?? 0;

  // PEPS: anda do lote mais novo para o mais antigo, somando o que é mais novo.
  const maisNovos = new Map();
  const lotes = new Array(g.producao.length);
  for (let n = g.producao.length - 1; n >= 0; n--) {
    const l = g.producao[n], k = norm(l.produto);
    const liquida = arred(l.quantidade - (l.perdas || 0));
    const restante = Math.max(0, arred(Math.min(liquida, saldoDe(l.produto) - (maisNovos.get(k) || 0))));
    maisNovos.set(k, (maisNovos.get(k) || 0) + liquida);
    const temValidade = l.validade !== null && l.validade !== undefined;
    const vence = temValidade ? somaDias(l.data, l.validade) : null;
    const dias = vence ? difDias(vence, hoje) : null;
    const situacao = !vence ? '' : restante <= 0 ? 'Sem saldo no lote' : dias < 0 ? 'VENCIDO'
      : dias <= g.params.alertaDias ? 'Vence em breve' : 'No prazo';
    lotes[n] = { ...l, liquida, restante, vence, dias, situacao };
  }

  const pedidos = g.pedidos.map(p => {
    const estoque = porNome.has(norm(p.produto)) ? saldoDe(p.produto) : null;
    return {
      ...p, estoque, situacao: situacaoPedido(p, hoje),
      total: p.valor === null ? null : arred(p.quantidade * p.valor),
      cobre: p.entregue === 'Sim' || estoque === null ? '' : estoque >= p.quantidade ? 'Sim' : 'Produzir',
    };
  });

  const emOrdem = (lista, campo, valores) => valores.flatMap(v => lista.filter(x => x[campo] === v));
  return {
    hoje, itens, porNome, lotes, pedidos,
    atencao: emOrdem(itens, 'status', ['REPOR', 'ATENÇÃO']),
    lotesAlerta: emOrdem(lotes, 'situacao', ['VENCIDO', 'Vence em breve']),
    pedidosAlerta: emOrdem(pedidos, 'situacao', ['ATRASADO', 'Entrega próxima', 'Falta receber']),
    repor: itens.filter(i => i.status === 'REPOR').length,
    emAtencao: itens.filter(i => i.status === 'ATENÇÃO').length,
    atrasados: pedidos.filter(p => p.situacao === 'ATRASADO').length,
    aEntregar: pedidos.filter(p => p.entregue !== 'Sim').length,
    aReceber: arred(g.vendas.filter(v => v.pagamento === FIADO).reduce((t, v) => t + totalVenda(v), 0)),
  };
}

export const totalVenda = v => (v.valor === null || v.valor === undefined ? 0 : arred(v.quantidade * v.valor));

export function vendasNoPeriodo(g, ini, fim) {
  const lista = g.vendas.filter(v => v.data >= ini && v.data <= fim);
  const nomes = g.modo === 'lite' ? CANAIS_LITE.map(c => c[0]) : g.listas.canais;
  const canais = new Map(nomes.map(n => [norm(n), { canal: n, quantidade: 0, valor: 0 }]));
  for (const v of lista) {
    const nome = g.modo === 'lite' ? canalLite(v.canal) : v.canal, k = norm(nome);
    if (!canais.has(k)) canais.set(k, { canal: nome, quantidade: 0, valor: 0 });
    const c = canais.get(k);
    c.quantidade = arred(c.quantidade + v.quantidade); c.valor = arred(c.valor + totalVenda(v));
  }
  return {
    lista, canais: [...canais.values()],
    total: arred(lista.reduce((t, v) => t + totalVenda(v), 0)),
    quantidade: arred(lista.reduce((t, v) => t + v.quantidade, 0)),
  };
}

export function ultimosMeses(g, hoje, n = 6) {
  return Array.from({ length: n }, (_, i) => {
    const m = mesDe(hoje, i - n + 1);
    return { ...m, valor: vendasNoPeriodo(g, m.ini, m.fim).total };
  });
}

// Calculadora de receita: quanto gasta para N unidades e até quantas dá para fazer.
export function calculadora(g, calc, produto, unidades) {
  const linhas = g.receitas.filter(r => norm(r.produto) === norm(produto) && r.quantidade > 0).map(r => {
    const it = calc.porNome.get(norm(r.item)), saldo = it?.saldo ?? 0;
    const precisa = arred(r.quantidade * unidades), falta = Math.max(0, arred(precisa - saldo));
    return { item: r.item, unidade: it?.unidade || '', porUnidade: r.quantidade, precisa, saldo, falta, max: arred(saldo / r.quantidade) };
  });
  return {
    linhas, cobre: linhas.length > 0 && linhas.every(l => l.falta === 0),
    maximo: linhas.length ? Math.max(0, Math.floor(Math.min(...linhas.map(l => l.max)))) : null,
  };
}

// O que muda no estoque ao registrar um lote.
export function previaProducao(g, calc, produto, quantidade, perdas) {
  const margem = g.params.margem;
  const usos = calculadora(g, calc, produto, quantidade).linhas.map(l => {
    const it = calc.porNome.get(norm(l.item)), depois = arred(l.saldo - l.precisa);
    return { ...l, depois, minimo: it?.minimo || 0, abaixo: statusItem(depois, it?.minimo, margem, 'completo') === 'REPOR' };
  });
  return { usos, entra: arred(quantidade - perdas) };
}

// Lite -> Completo. O saldo não muda: só os nomes ficam completos.
export function migrarParaCompleto(g, pagamentoDasPagas = '') {
  for (const m of g.movimentos) if (m.lite) {
    m.motivo = AJUSTE;
    m.obs = m.obs ? `${m.obs} (migrado do Lite)` : 'migrado do Lite';
    delete m.lite;
  }
  for (const v of g.vendas) if (v.lite) { if (!v.pagamento) v.pagamento = pagamentoDasPagas; delete v.lite; }
  g.modo = 'completo';
  return g;
}

export function novoGrupo(nome, modo = 'completo') {
  return {
    id: novoId(), nome, modo, params: { margem: 0.5, alertaDias: 30 }, listas: listasPadrao(),
    itens: [], receitas: [], movimentos: [], producao: [], vendas: [], pedidos: [],
    criadoEm: new Date().toISOString(), backupEm: null, lembrarBackup: true,
  };
}
let seq = 0;
export const novoId = () => Date.now().toString(36) + (seq++).toString(36) + Math.random().toString(36).slice(2, 8);

// Acrescentar sem duplicar: compara quantas vezes cada lançamento aparece no arquivo e no aparelho.
export function acrescentarNovos(g, dados, ignorarMotivo = false) {
  const chaves = {
    itens: i => norm(i.nome),
    receitas: r => [r.produto, r.item].map(norm).join('|'),
    movimentos: m => [m.data, norm(m.item), m.tipo, m.quantidade, ignorarMotivo ? '' : norm(m.motivo)].join('|'),
    producao: l => [l.data, norm(l.lote), norm(l.produto), l.quantidade].join('|'),
    vendas: v => [v.data, norm(v.canal), norm(v.produto), v.quantidade, v.valor].join('|'),
    pedidos: p => [norm(p.numero), norm(p.cliente), norm(p.produto), p.data, p.quantidade].join('|'),
  };
  const novos = {};
  for (const [nome, chave] of Object.entries(chaves)) {
    const tem = new Map();
    for (const x of g[nome]) tem.set(chave(x), (tem.get(chave(x)) || 0) + 1);
    novos[nome] = dados[nome].filter(x => {
      const k = chave(x), n = tem.get(k) || 0;
      if (n > 0) { tem.set(k, n - 1); return false; }
      return true;
    });
  }
  return novos;
}

// "2,5" "1.250,00" "R$ 25,00" -> número. Vazio -> null. Texto -> NaN.
export function lerNumero(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  let s = String(v).replace(/R\$|\s/g, '');
  if (s === '') return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  return /^-?\d*\.?\d+$|^-?\d+\.$/.test(s) ? Number(s) : NaN;
}
