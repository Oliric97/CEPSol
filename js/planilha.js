// Importar e exportar as planilhas dos dois modelos (Completo e Lite).
import { Livro, criarZip, colLetra, escXml, CAB } from './xlsx.js';
import * as R from './regras.js';

const { norm, semAcento, novoId } = R;
export class ErroPlanilha extends Error {}

// Colunas de entrada (amarelas). [campo, começos aceitos do cabeçalho, tipo]
const COMPLETO = {
  itens: ['ITENS', [['categoria', ['categoria']], ['nome', ['item']], ['unidade', ['unidade']], ['minimo', ['estoque minimo'], 'num'],
    ['prazo', ['prazo'], 'num'], ['fornecedor', ['onde comprar', 'fornecedor']]]],
  receitas: ['RECEITAS', [['produto', ['produto']], ['item', ['item consumido']], ['quantidade', ['qtd por 1', 'quantidade'], 'num']]],
  movimentos: ['MOVIMENTOS', [['data', ['data'], 'data'], ['item', ['item']], ['tipo', ['tipo']], ['motivo', ['motivo']],
    ['quantidade', ['quantidade', 'qtd'], 'num'], ['custo', ['custo'], 'num'], ['obs', ['observacao']]]],
  producao: ['PRODUCAO', [['data', ['data'], 'data'], ['lote', ['lote']], ['produto', ['produto']], ['quantidade', ['qtd produzida', 'quantidade'], 'num'],
    ['perdas', ['perdas'], 'num'], ['quem', ['quem']], ['obs', ['observacao']], ['validade', ['validade'], 'num', 'opcional']]],
  vendas: ['VENDAS', [['data', ['data'], 'data'], ['canal', ['canal']], ['produto', ['produto']], ['quantidade', ['qtd', 'quantidade'], 'num'],
    ['valor', ['valor'], 'num'], ['pagamento', ['forma de pagamento']], ['obs', ['cliente', 'observacao']]]],
  pedidos: ['PEDIDOS', [['numero', ['n']], ['data', ['data do pedido'], 'data'], ['cliente', ['cliente']], ['produto', ['produto']],
    ['quantidade', ['qtd', 'quantidade'], 'num'], ['valor', ['valor'], 'num'], ['entrega', ['entrega prometida'], 'data'], ['pago', ['pago']], ['entregue', ['entregue']]]],
};
const LITE = {
  itens: ['Estoque', [['nome', ['item']], ['categoria', ['categoria']], ['unidade', ['unidade']], ['minimo', ['estoque minimo', 'minimo'], 'num']]],
  registro: ['Estoque', [['data', ['data'], 'data'], ['item', ['item']], ['entrou', ['entrou'], 'num'], ['saiu', ['saiu'], 'num'], ['obs', ['observacao']]]],
  vendas: ['Vendas', [['data', ['data'], 'data'], ['canal', ['canal']], ['produto', ['produto']], ['quantidade', ['qtd', 'quantidade'], 'num'],
    ['valor', ['valor'], 'num'], ['pagou', ['pagou', 'pago']], ['obs', ['cliente', 'observacao']]]],
  pedidos: ['Pedidos', COMPLETO.pedidos[1]],
};

const cab = v => semAcento(v).replace(/[ºª°.:?]/g, '').trim();

// Acha a linha de cabeçalho e a coluna de cada campo.
function acharColunas(folha, campos, aba) {
  const bate = (texto, nomes) => nomes.some(n => (n === 'n' ? texto === 'n' || texto === 'no' || texto === 'numero' : texto.startsWith(n)));
  let melhor = [];
  for (let l = 1; l <= Math.min(folha.ultima, 40); l++) {
    const textos = [];
    for (let c = 1; c <= 26; c++) textos[c] = cab(folha.valor(colLetra(c) + l));
    // Começa em cada coluna que bate com o 1º campo: na aba Estoque do Lite há duas tabelas.
    for (let ini = 1; ini <= 26; ini++) {
      if (!textos[ini] || !bate(textos[ini], campos[0][1])) continue;
      const cols = {}; let c = ini;
      for (const [campo, nomes] of campos) {
        let k = c;
        while (k <= 26 && !(textos[k] && bate(textos[k], nomes))) k++;
        if (k <= 26) { cols[campo] = colLetra(k); c = k + 1; }
      }
      const achados = Object.keys(cols);
      if (campos.every(([c, , , op]) => cols[c] || op)) return { linha: l, cols };
      if (achados.length > melhor.length) melhor = achados;
    }
  }
  const falta = campos.filter(([c, , , op]) => !op && !melhor.includes(c)).map(([, n]) => `«${n[0] === 'n' ? 'Nº' : n[0]}»`);
  throw new ErroPlanilha(`A aba ${aba} está diferente do modelo: não achei a coluna ${falta.join(', ')}. Peça à técnica do Cesol o modelo certo.`);
}

function lerTabela(livro, folha, aba, campos, erros, parar) {
  const { linha, cols } = acharColunas(folha, campos, aba), saida = [];
  for (let l = linha + 1; l <= folha.ultima; l++) {
    if (parar && l >= parar) break;
    const bruto = campos.map(([c]) => (cols[c] ? folha.valor(cols[c] + l) : null));
    if (bruto.every(v => v === null)) continue;
    const reg = { _l: l };
    campos.forEach(([campo, nomes, tipo], i) => {
      let v = bruto[i];
      if (tipo === 'num') {
        if (/^\s*[-–—]\s*$/.test(v)) v = null; // muita gente põe um tracinho no que não tem
        v = R.lerNumero(v);
        if (Number.isNaN(v) || v < 0) { erros.push({ aba, linha: l, msg: `«${bruto[i]}» não serve em «${nomes[0]}». Use só números, sem sinal de menos.` }); v = null; reg._erro = true; }
      } else if (tipo === 'data') {
        const original = v;
        v = lerData(v, livro.base1904);
        if (v === undefined) { erros.push({ aba, linha: l, msg: `A data «${original}» não é válida. Use dia/mês/ano, como 05/12/2026.` }); v = null; reg._erro = true; }
      } else v = v === null ? '' : String(v);
      reg[campo] = v;
    });
    saida.push(reg);
  }
  return { linhas: saida, linha, cols };
}

function lerData(v, base1904) {
  if (v === null) return null;
  let iso;
  if (typeof v === 'number') iso = v > 0 && v < 80000 ? R.serialParaISO(v + (base1904 ? 1462 : 0)) : '';
  else {
    const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(v.trim());
    iso = m ? `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : v.trim();
  }
  return R.dataValida(iso) ? iso : undefined;
}

const VERSAO_OK = v => ['1', '1.0', '1,0'].includes(String(v ?? '').trim());

export async function lerPlanilha(buffer) {
  let livro;
  try { livro = await Livro.abrir(buffer); } catch (e) {
    throw new ErroPlanilha(e.message === 'grande' ? 'Este arquivo é grande demais para o app.'
      : 'Não consegui abrir este arquivo. Escolha a planilha do Excel que termina em .xlsx.');
  }
  const tem = n => livro.abas.some(a => a.nome.trim().toLowerCase() === n.toLowerCase());
  try {
    if (tem('ITENS')) return await lerCompleto(livro, tem);
    if (tem('Estoque')) {
      const v = (await livro.folha('Estoque')).valor('M3');
      if (/^(prodsol|cepsol)\s+lite\s+1([.,]0)?$/i.test(String(v ?? '').trim())) return await lerLite(livro, tem, String(v));
      throw new ErroPlanilha(v ? `Esta planilha é de uma versão que o app não conhece («${v}»). Peça à técnica do Cesol o modelo atual.`
        : 'Não achei a versão do modelo nesta planilha (aba Estoque, célula M3). Peça à técnica do Cesol o modelo atual.');
    }
  } catch (e) {
    if (e instanceof ErroPlanilha) throw e;
    throw new ErroPlanilha('Esta planilha está com defeito e não abriu direito. Abra no Excel, salve de novo e tente outra vez.');
  }
  throw new ErroPlanilha('Esta planilha não é um modelo do CEPSol. Peça à técnica do Cesol o arquivo certo.');
}

// Confere nomes e listas. Troca "MEL " por "Mel" quando só muda maiúscula ou espaço, como o Excel faz.
function conferidor(erros) {
  return {
    erro: (r, aba, msg) => { erros.push({ aba, linha: r._l, msg }); },
    daLista(r, campo, aba, lista, rotulo, vazioOk) {
      if (!r[campo]) { if (!vazioOk) erros.push({ aba, linha: r._l, msg: `Falta preencher ${rotulo}.` }); return; }
      const achou = lista.find(x => norm(x) === norm(r[campo]));
      if (achou) r[campo] = achou;
      else erros.push({ aba, linha: r._l, msg: `${rotulo[0].toUpperCase() + rotulo.slice(1)} «${r[campo]}» não existe na lista.` });
    },
    nome(r, campo, aba, itens, abaItens, rotulo = 'item') {
      if (!r[campo]) { erros.push({ aba, linha: r._l, msg: `Falta escolher o ${rotulo}.` }); return; }
      const achou = itens.find(i => norm(i.nome) === norm(r[campo]));
      if (achou) r[campo] = achou.nome;
      else erros.push({ aba, linha: r._l, msg: `«${r[campo]}» não está cadastrado na aba ${abaItens}. Confira se o nome está igual.` });
    },
    preciso(r, campo, aba, rotulo) {
      if ((r[campo] === null || r[campo] === '') && !r._erro) erros.push({ aba, linha: r._l, msg: `Falta preencher ${rotulo}.` });
    },
  };
}
function unicos(itens, aba, erros) {
  const visto = new Map();
  for (const i of itens) {
    const k = norm(i.nome);
    if (k && visto.has(k)) erros.push({ aba, linha: i._l, msg: `«${i.nome}» está repetido (já aparece na linha ${visto.get(k)}). Cada item precisa de um nome único.` });
    else visto.set(k, i._l);
  }
}
const pronto = (lista, mapa = x => x) => lista.map(r => { const { _l, _erro, ...x } = r; return { id: novoId(), ...mapa(x) }; });

function conferirPedidos(pedidos, aba, itens, abaItens, c) {
  for (const p of pedidos) {
    c.preciso(p, 'data', aba, 'a data do pedido'); c.preciso(p, 'cliente', aba, 'o cliente'); c.preciso(p, 'quantidade', aba, 'a quantidade');
    c.nome(p, 'produto', aba, itens, abaItens, 'produto');
    p.pago = p.pago || 'Não'; p.entregue = p.entregue || 'Não';
    c.daLista(p, 'pago', aba, ['Sim', 'Parcial', 'Não'], '«Pago?»'); c.daLista(p, 'entregue', aba, ['Sim', 'Não'], '«Entregue?»');
  }
}

async function lerCompleto(livro, tem) {
  for (const a of ['PAINEL', 'RECEITAS', 'MOVIMENTOS', 'PRODUCAO', 'VENDAS', 'PEDIDOS', 'LISTAS'])
    if (!tem(a)) throw new ErroPlanilha(`Falta a aba ${a} nesta planilha. Peça à técnica do Cesol o modelo certo.`);
  const versao = tem('LEIA-ME') ? (await livro.folha('LEIA-ME')).valor('B3') : null, avisos = [], erros = [];
  if (versao !== null && !VERSAO_OK(versao)) throw new ErroPlanilha(`Esta planilha é de uma versão que o app não conhece («${versao}»). Peça à técnica do Cesol o modelo atual.`);
  // As matrizes em uso hoje estão sem o número em B3. As abas e colunas são conferidas uma a uma, então só avisamos.
  if (versao === null) avisos.push('A planilha está sem o número da versão (aba LEIA-ME, célula B3). As abas e colunas conferem com o modelo 1.0.');

  const fl = await livro.folha('LISTAS'), listas = R.listasPadrao();
  const colunas = { categorias: 'A', tipos: 'B', motivos: 'C', canais: 'D', pagamentos: 'G', unidades: 'I' };
  for (const [nome, col] of Object.entries(colunas)) {
    const v = [];
    for (let l = 5; l <= Math.max(43, fl.ultima); l++) { const x = fl.valor(col + l); if (x !== null) v.push(String(x)); }
    if (v.length) listas[nome] = v;
  }
  const d = {};
  for (const [nome, [aba, campos]] of Object.entries(COMPLETO)) {
    const t = lerTabela(livro, await livro.folha(aba), aba, campos, erros);
    d[nome] = t.linhas;
    if (nome === 'producao' && !t.cols.validade) avisos.push('Esta planilha é do modelo antigo, sem validade dos lotes. Os lotes entram sem validade.');
  }

  const c = conferidor(erros), I = d.itens;
  for (const i of I) { c.preciso(i, 'nome', 'ITENS', 'o nome do item'); c.daLista(i, 'categoria', 'ITENS', listas.categorias, 'a categoria'); }
  unicos(I, 'ITENS', erros);
  for (const r of d.receitas) { c.nome(r, 'produto', 'RECEITAS', I, 'ITENS', 'produto'); c.nome(r, 'item', 'RECEITAS', I, 'ITENS'); c.preciso(r, 'quantidade', 'RECEITAS', 'a quantidade'); }
  for (const m of d.movimentos) {
    c.preciso(m, 'data', 'MOVIMENTOS', 'a data'); c.nome(m, 'item', 'MOVIMENTOS', I, 'ITENS');
    c.daLista(m, 'tipo', 'MOVIMENTOS', listas.tipos, 'o tipo'); c.daLista(m, 'motivo', 'MOVIMENTOS', listas.motivos, 'o motivo', true);
    c.preciso(m, 'quantidade', 'MOVIMENTOS', 'a quantidade');
  }
  for (const l of d.producao) {
    c.preciso(l, 'data', 'PRODUCAO', 'a data'); c.nome(l, 'produto', 'PRODUCAO', I, 'ITENS', 'produto'); c.preciso(l, 'quantidade', 'PRODUCAO', 'a quantidade produzida');
    if ((l.perdas || 0) > (l.quantidade || 0) && !l._erro) c.erro(l, 'PRODUCAO', 'As perdas são maiores que a quantidade produzida.');
  }
  for (const v of d.vendas) {
    c.preciso(v, 'data', 'VENDAS', 'a data'); c.daLista(v, 'canal', 'VENDAS', listas.canais, 'o canal'); c.nome(v, 'produto', 'VENDAS', I, 'ITENS', 'produto');
    c.preciso(v, 'quantidade', 'VENDAS', 'a quantidade'); c.daLista(v, 'pagamento', 'VENDAS', listas.pagamentos, 'a forma de pagamento', true);
  }
  conferirPedidos(d.pedidos, 'PEDIDOS', I, 'ITENS', c);

  const painel = await livro.folha('PAINEL'), margem = R.lerNumero((await livro.folha('ITENS')).valor('D3'));
  let alerta = null;
  for (let l = 40; l <= 60 && alerta === null; l++) if (cab(painel.valor('K' + l)).startsWith('prazo de alerta')) alerta = R.lerNumero(painel.valor('P' + l));
  return fechar({
    modelo: 'completo', versao: versao === null ? 'sem número' : '1.0', nome: String(painel.valor('E3') ?? ''), avisos, erros, listas,
    params: { margem: margem >= 0 ? margem : 0.5, alertaDias: alerta >= 0 && alerta !== null ? Math.round(alerta) : 30 },
    dados: {
      itens: pronto(I), receitas: pronto(d.receitas), movimentos: pronto(d.movimentos),
      producao: pronto(d.producao, l => ({ ...l, perdas: l.perdas || 0 })), vendas: pronto(d.vendas), pedidos: pronto(d.pedidos),
    },
  });
}

async function lerLite(livro, tem, versao) {
  for (const a of ['Vendas', 'Pedidos']) if (!tem(a)) throw new ErroPlanilha(`Falta a aba ${a} nesta planilha. Peça à técnica do Cesol o modelo certo.`);
  const erros = [], c = conferidor(erros), est = await livro.folha('Estoque');
  const reg = lerTabela(livro, est, 'Estoque', LITE.registro[1], erros);
  const cabItens = acharColunas(est, LITE.itens[1], 'Estoque').linha;
  const I = lerTabela(livro, est, 'Estoque', LITE.itens[1], erros, reg.linha > cabItens ? reg.linha : 0).linhas;
  const vendas = lerTabela(livro, await livro.folha('Vendas'), 'Vendas', LITE.vendas[1], erros).linhas;
  const pedidos = lerTabela(livro, await livro.folha('Pedidos'), 'Pedidos', LITE.pedidos[1], erros).linhas;
  for (const i of I) { c.preciso(i, 'nome', 'Estoque', 'o nome do item'); c.daLista(i, 'categoria', 'Estoque', ['Insumo', 'Embalagem', 'Rótulo', 'Produto'], 'a categoria'); }
  unicos(I, 'Estoque', erros);
  const movimentos = [];
  for (const m of reg.linhas) {
    c.preciso(m, 'data', 'Estoque', 'a data'); c.nome(m, 'item', 'Estoque', I, 'Estoque');
    if (m.entrou === null && m.saiu === null && !m._erro) c.erro(m, 'Estoque', 'Falta dizer quanto entrou ou quanto saiu.');
    for (const [campo, tipo] of [['entrou', 'Entrada'], ['saiu', 'Saída']])
      if (m[campo]) movimentos.push({ data: m.data, item: m.item, tipo, motivo: '', quantidade: m[campo], custo: null, obs: m.obs, lite: true });
  }
  for (const v of vendas) {
    c.preciso(v, 'data', 'Vendas', 'a data'); c.daLista(v, 'canal', 'Vendas', R.CANAIS_LITE.map(x => x[0]), 'o canal');
    c.nome(v, 'produto', 'Vendas', I, 'Estoque', 'produto'); c.preciso(v, 'quantidade', 'Vendas', 'a quantidade');
    c.daLista(v, 'pagou', 'Vendas', ['Sim', 'Não'], '«Pagou?»');
  }
  conferirPedidos(pedidos, 'Pedidos', I, 'Estoque', c);
  return fechar({
    modelo: 'lite', versao, nome: String(est.valor('B3') ?? ''), avisos: [], erros, listas: null, params: null,
    dados: {
      itens: pronto(I, i => ({ ...i, categoria: i.categoria === 'Produto' ? R.PRODUTO : i.categoria, prazo: null, fornecedor: '' })),
      receitas: [], movimentos: pronto(movimentos), producao: [],
      vendas: pronto(vendas, ({ pagou, ...v }) => ({ ...v, canal: R.CANAIS_LITE.find(x => x[0] === v.canal)?.[1] ?? v.canal, pagamento: pagou === 'Não' ? R.FIADO : '', lite: true })),
      pedidos: pronto(pedidos),
    },
  });
}

function fechar(r) {
  if (r.dados.itens.length > R.LIMITES.itens) r.erros.push({ aba: 'ITENS', linha: '', msg: `O app aceita até ${R.LIMITES.itens} itens.` });
  r.exemplo = semAcento(r.nome).includes('casa de mel vale da serra') || r.dados.itens.some(i => norm(i.nome) === 'mel 300 g');
  r.erros.sort((a, b) => String(a.aba).localeCompare(b.aba) || a.linha - b.linha);
  return r;
}

// ---------- exportar ----------
export async function exportarPlanilha(g, calc, periodo, modelo) {
  if (g.modo === 'lite') return exportarLite(g, calc, modelo);
  return exportarCompleto(g, calc, periodo, modelo);
}

const ABAS = { itens: 'ITENS', receitas: 'RECEITAS', movimentos: 'MOVIMENTOS', producao: 'PRODUCAO', vendas: 'VENDAS', pedidos: 'PEDIDOS' };

// Preenche o modelo original: as fórmulas continuam vivas e os resultados já vão gravados.
async function exportarCompleto(g, calc, periodo, modelo) {
  for (const [n, aba] of Object.entries(ABAS)) if (g[n].length > R.LIMITES[n])
    throw new ErroPlanilha(`A aba ${aba} da planilha só tem espaço para ${R.LIMITES[n]} linhas e você tem ${g[n].length}. Faça o backup e avise a técnica do Cesol.`);
  const livro = await Livro.abrir(modelo), serial = d => (d ? R.isoParaSerial(d) : null);
  const F = {};
  for (const a of ['LEIA-ME', 'PAINEL', 'LISTAS', ...Object.values(ABAS)]) F[a] = await livro.folha(a);
  const linha = (f, l, valores) => { for (const [col, v] of Object.entries(valores)) f.por(col + l, v); };
  const contas = (f, l, valores) => { for (const [col, v] of Object.entries(valores)) f.calculado(col + l, v); };
  const ordem = lista => new Map(lista.map((x, i) => [x.id, i + 1]));

  F['LEIA-ME'].por('A3', 'Versão do modelo'); F['LEIA-ME'].por('B3', '1.0');
  const L = { categorias: 'A', tipos: 'B', motivos: 'C', canais: 'D', pagamentos: 'G', unidades: 'I' };
  for (const [n, col] of Object.entries(L)) g.listas[n].forEach((v, i) => F.LISTAS.por(col + (5 + i), v));

  F.ITENS.por('D3', g.params.margem);
  const oa = ordem(calc.atencao), op = ordem(calc.itens.filter(i => i.categoria === R.PRODUTO));
  calc.itens.forEach((i, n) => {
    const l = n + 5;
    linha(F.ITENS, l, { A: i.categoria, B: i.nome, C: i.unidade, D: i.minimo, E: i.prazo, F: i.fornecedor });
    contas(F.ITENS, l, { G: i.entradas, H: i.saidas, I: i.produzido, J: i.consumido, K: i.vendido, L: i.saldo, M: i.status, N: i.acao, O: oa.get(i.id) ?? '', P: op.get(i.id) ?? '' });
  });
  calc.itens.filter(i => i.categoria === R.PRODUTO).forEach((i, n) => F.LISTAS.calculado('H' + (5 + n), i.nome));
  g.receitas.forEach((r, n) => {
    linha(F.RECEITAS, n + 5, { A: r.produto, B: r.item, C: r.quantidade });
    contas(F.RECEITAS, n + 5, { D: calc.porNome.get(norm(r.item))?.unidade ?? '' });
  });
  g.movimentos.forEach((m, n) => linha(F.MOVIMENTOS, n + 5, { A: serial(m.data), B: m.item, C: m.tipo, D: m.motivo, E: m.quantidade, F: m.custo, G: m.obs }));
  const ol = ordem(calc.lotesAlerta);
  calc.lotes.forEach((p, n) => {
    const l = n + 5;
    linha(F.PRODUCAO, l, { A: serial(p.data), B: p.lote, C: p.produto, D: p.quantidade, E: p.perdas, F: p.quem, G: p.obs, H: p.validade });
    contas(F.PRODUCAO, l, { I: p.vence ? serial(p.vence) : '', J: p.liquida, K: p.restante, L: p.dias ?? '', M: p.situacao, N: ol.get(p.id) ?? '' });
  });
  g.vendas.forEach((v, n) => {
    linha(F.VENDAS, n + 5, { A: serial(v.data), B: v.canal, C: v.produto, D: v.quantidade, E: v.valor, G: v.pagamento, H: v.obs });
    contas(F.VENDAS, n + 5, { F: v.valor === null ? '' : R.totalVenda(v) });
  });
  const od = ordem(calc.pedidosAlerta);
  calc.pedidos.forEach((p, n) => {
    const l = n + 5, num = R.lerNumero(p.numero);
    linha(F.PEDIDOS, l, { A: Number.isFinite(num) && String(num) === String(p.numero) ? num : p.numero, B: serial(p.data), C: p.cliente, D: p.produto, E: p.quantidade, F: p.valor, H: serial(p.entrega), I: p.pago, J: p.entregue });
    contas(F.PEDIDOS, l, { G: p.total ?? '', K: p.situacao, L: p.estoque ?? '', M: p.cobre, N: od.get(p.id) ?? '' });
  });

  // PAINEL
  const P = F.PAINEL, v = R.vendasNoPeriodo(g, periodo.ini, periodo.fim);
  P.por('E3', g.nome); P.por('E4', serial(periodo.ini)); P.por('H4', serial(periodo.fim)); P.por('P49', g.params.alertaDias);
  P.calculado('B1', 'PAINEL  |  ' + g.nome);
  // A tabela do PAINEL só mostra 6 canais. Se houver venda em outro canal, o TOTAL passa a somar todas.
  const fixos = [0, 1, 5, 2, 3, 4].map(i => norm(g.listas.canais[i]));
  const porCanal = new Map(v.canais.map(c => [norm(c.canal), c.valor]));
  if (v.canais.some(c => c.valor && !fixos.includes(norm(c.canal))))
    P.formula('P41', 'SUMIFS(VENDAS!$F$5:$F$1000,VENDAS!$A$5:$A$1000,">="&$E$4,VENDAS!$A$5:$A$1000,"<="&$H$4)');
  let pct = 0;
  fixos.forEach((k, i) => {
    const valor = porCanal.get(k) || 0, p = v.total ? valor / v.total : 0; pct += p;
    P.calculado('K' + (35 + i), g.listas.canais[[0, 1, 5, 2, 3, 4][i]] ?? ''); P.calculado('P' + (35 + i), valor); P.calculado('R' + (35 + i), p);
  });
  P.calculado('P41', v.total); P.calculado('R41', pct);
  const cartoes = { B6: calc.itens.length, E6: calc.repor, H6: calc.emAtencao, K6: calc.atrasados, N6: calc.aEntregar, Q6: v.total };
  for (const [r, x] of Object.entries(cartoes)) P.calculado(r, x);
  for (let n = 0; n < 10; n++) {
    const i = calc.atencao[n];
    contas(P, 11 + n, { B: i?.nome ?? (n || calc.atencao.length ? '' : 'Tudo certo! Nenhum item precisa de reposição.'), E: i?.categoria ?? '', G: i?.saldo ?? '', H: i ? i.minimo || 0 : '', I: i?.acao ?? '' });
  }
  for (let n = 0; n < 8; n++) {
    const p = calc.pedidosAlerta[n], t = calc.lotesAlerta[n];
    contas(P, 24 + n, { B: p?.cliente ?? (n || calc.pedidosAlerta.length ? '' : 'Nenhum pedido pendente de atenção.'), E: p?.produto ?? '', G: p?.quantidade ?? '', H: p?.entrega ? serial(p.entrega) : '', I: p?.situacao ?? '' });
    contas(P, 48 + n, { B: t?.produto ?? (n || calc.lotesAlerta.length ? '' : 'Nenhum lote vencido ou perto de vencer.'), D: t?.lote ?? '', F: t?.restante ?? '', G: t ? serial(t.vence) : '', I: t ? textoVence(t.dias) : '' });
  }
  P.calculado('P47', calc.lotes.filter(l => l.situacao === 'VENCIDO').length);
  P.calculado('P48', calc.lotes.filter(l => l.situacao === 'Vence em breve').length);
  const st = ['REPOR', 'ATENÇÃO', 'OK'], conta = (cat, s) => calc.itens.filter(i => (!cat || i.categoria === cat) && i.status === s).length;
  g.listas.categorias.slice(0, 4).forEach((cat, n) => contas(P, 62 + n, { B: cat, E: conta(cat, st[0]), F: conta(cat, st[1]), G: conta(cat, st[2]) }));
  contas(P, 66, { E: conta(null, st[0]), F: conta(null, st[1]), G: conta(null, st[2]) });
  R.ultimosMeses(g, calc.hoje).forEach((m, n) => contas(P, 62 + n, { K: `${Number(m.ini.slice(5, 7))}/${m.ini.slice(0, 4)}`, L: m.valor, N: serial(m.ini) }));
  return livro.salvar();
}
export const textoVence = d => (d < 0 ? `VENCIDO há ${-d} d` : d === 0 ? 'Vence hoje' : `Vence em ${d} d`);

const categoriaPlanilha = c => (['Insumo', 'Embalagem', 'Rótulo'].includes(c) ? c : c === R.PRODUTO ? 'Produto' : 'Insumo');
const CABE_LITE = { itens: 40, registro: 400, vendas: 500, pedidos: 200 };

// Lite: preenche o modelo original, com logos e fórmulas.
async function exportarLite(g, calc, modelo) {
  const reg = registroLite(g);
  // Passou do espaço do modelo: usa uma planilha simples, sem limite, que o app também importa.
  if (calc.itens.length > CABE_LITE.itens || reg.length > CABE_LITE.registro || g.vendas.length > CABE_LITE.vendas || calc.pedidos.length > CABE_LITE.pedidos) return exportarLiteSimples(g, calc, reg);
  const livro = await Livro.abrir(modelo), serial = d => (d ? R.isoParaSerial(d) : null);
  const [E, V, P] = [await livro.folha('Estoque'), await livro.folha('Vendas'), await livro.folha('Pedidos')];
  const linha = (f, l, valores) => { for (const [col, v] of Object.entries(valores)) f.por(col + l, v); };
  const contas = (f, valores) => { for (const [ref, v] of Object.entries(valores)) f.calculado(ref, v); };
  E.por('B3', g.nome);
  contas(E, { A6: calc.itens.length, C6: calc.repor, F6: calc.emAtencao });
  calc.itens.forEach((i, n) => {
    const l = n + 9, entrou = reg.filter(r => norm(r.item) === norm(i.nome)), soma = c => R.arred(entrou.reduce((t, r) => t + (r[c] || 0), 0));
    const vendido = R.arred(g.vendas.filter(v => norm(v.produto) === norm(i.nome)).reduce((t, v) => t + v.quantidade, 0));
    linha(E, l, { A: i.nome, B: categoriaPlanilha(i.categoria), C: i.unidade, D: i.minimo });
    contas(E, { ['E' + l]: soma('entrou'), ['F' + l]: soma('saiu'), ['G' + l]: vendido, ['H' + l]: i.saldo, ['I' + l]: i.status, ['J' + l]: i.acao });
  });
  reg.forEach((r, n) => linha(E, n + 9, { L: serial(r.data), M: r.item, N: r.entrou, O: r.saiu, P: r.obs }));

  const mes = R.mesDe(calc.hoje), v = R.vendasNoPeriodo(g, mes.ini, mes.fim);
  contas(V, { A6: v.total, C6: R.arred(g.vendas.reduce((t, x) => t + R.totalVenda(x), 0)), D6: calc.aReceber, K13: v.total });
  R.CANAIS_LITE.forEach(([nome], n) => {
    const valor = v.canais.find(c => c.canal === nome)?.valor || 0;
    contas(V, { ['K' + (9 + n)]: valor, ['L' + (9 + n)]: v.total ? valor / v.total : 0 });
  });
  g.vendas.forEach((x, n) => {
    linha(V, n + 9, { A: serial(x.data), B: R.canalLite(x.canal), C: x.produto, D: x.quantidade, E: x.valor, G: x.pagamento === R.FIADO ? 'Não' : 'Sim', H: x.obs });
    contas(V, { ['F' + (n + 9)]: x.valor === null ? '' : R.totalVenda(x) });
  });

  contas(P, { A6: calc.atrasados, D6: calc.pedidos.filter(p => p.situacao === 'Entrega próxima').length, F6: calc.aEntregar, I6: R.arred(calc.pedidos.reduce((t, p) => t + (p.pago === 'Não' ? p.total || 0 : 0), 0)) });
  calc.pedidos.forEach((p, n) => {
    const l = n + 9, num = R.lerNumero(p.numero);
    linha(P, l, { A: Number.isFinite(num) && String(num) === String(p.numero) ? num : p.numero, B: serial(p.data), C: p.cliente, D: p.produto, E: p.quantidade, F: p.valor, H: serial(p.entrega), I: p.pago, J: p.entregue });
    contas(P, { ['G' + l]: p.total ?? '', ['K' + l]: p.situacao, ['L' + l]: p.estoque ?? '', ['M' + l]: p.cobre });
  });
  return livro.salvar();
}

async function exportarLiteSimples(g, calc, reg) {
  const T = v => ({ v }), C = v => ({ v, s: 1 }), E = v => ({ v, s: 2 }), D = d => ({ v: d ? R.isoParaSerial(d) : null, s: 3 });
  const M = v => ({ v, s: 4 }), X = (v, f, s = 5) => ({ v, f, s });
  const n = Math.max(calc.itens.length, reg.length);
  const est = [[{ v: 'CEPSol Lite: estoque', s: 6 }], [], [T('Empreendimento:'), E(g.nome), ...Array(9).fill(T(null)), T('Versão:'), T('ProdSol Lite 1.0')], [],
    ['Item', 'Categoria', 'Unidade', 'Estoque mínimo', 'Saldo', 'Status', 'Ação', null, 'Data', 'Item', 'Entrou', 'Saiu', 'Observação'].map(x => (x ? C(x) : T(null)))];
  for (let k = 0; k < n; k++) {
    const i = calc.itens[k], r = reg[k], l = k + 6;
    est.push([
      ...(i ? [E(i.nome), E(categoriaPlanilha(i.categoria)), E(i.unidade), E(i.minimo),
        X(i.saldo, `SUMIFS($K$6:$K$2000,$J$6:$J$2000,A${l})-SUMIFS($L$6:$L$2000,$J$6:$J$2000,A${l})-SUMIFS(Vendas!$D$4:$D$2000,Vendas!$C$4:$C$2000,A${l})`),
        X(i.status, `IF(D${l}="","SEM MÍNIMO",IF(E${l}<=D${l},"REPOR",IF(E${l}<=D${l}*1.5,"ATENÇÃO","OK")))`),
        X(i.acao, `IF(F${l}="REPOR",IF(B${l}="Produto","Produzir agora","Comprar agora"),IF(F${l}="ATENÇÃO","Programar reposição",""))`)] : Array(7).fill(T(null))),
      T(null), ...(r ? [D(r.data), E(r.item), E(r.entrou), E(r.saiu), E(r.obs)] : []),
    ]);
  }
  const ven = [[{ v: 'CEPSol Lite: vendas', s: 6 }], [], ['Data', 'Canal', 'Produto', 'Quantidade', 'Valor unitário', 'Pagou?', 'Cliente ou observação', 'Total'].map(C),
    ...g.vendas.map((v, k) => [D(v.data), E(R.canalLite(v.canal)), E(v.produto), E(v.quantidade), M(v.valor), E(v.pagamento === R.FIADO ? 'Não' : 'Sim'), E(v.obs), X(R.totalVenda(v), `D${k + 4}*E${k + 4}`, 7)])];
  const ped = [[{ v: 'CEPSol Lite: pedidos', s: 6 }], [], ['Nº', 'Data do pedido', 'Cliente', 'Produto', 'Quantidade', 'Valor unitário', 'Entrega prometida', 'Pago?', 'Entregue?', 'Situação', 'Estoque atual', 'Cobre o pedido?'].map(C),
    ...calc.pedidos.map(p => [E(p.numero), D(p.data), E(p.cliente), E(p.produto), E(p.quantidade), M(p.valor), D(p.entrega), E(p.pago), E(p.entregue), X(p.situacao), X(p.estoque), X(p.cobre)])];
  return montarLivro([['Estoque', est, [26, 14, 10, 12, 10, 14, 22, 3, 12, 26, 10, 10, 30]], ['Vendas', ven, [12, 30, 24, 12, 14, 10, 34, 14]], ['Pedidos', ped, [6, 14, 26, 24, 12, 14, 16, 10, 11, 18, 14, 16]]]);
}

// Se o grupo já usou o Completo, o que saiu e entrou pela produção e pela consignação vira linha
// de entrada ou saída, para o saldo da planilha Lite continuar igual ao do app.
function registroLite(g) {
  const linha = (data, item, q, obs) => ({ data, item, entrou: q > 0 ? R.arred(q) : null, saiu: q < 0 ? R.arred(-q) : null, obs });
  const reg = g.movimentos.map(m => linha(m.data, m.item, m.tipo === 'Entrada' ? m.quantidade : -m.quantidade, m.obs || m.motivo));
  for (const l of g.producao) {
    reg.push(linha(l.data, l.produto, l.quantidade - (l.perdas || 0), `Produção ${l.lote}`.trim()));
    for (const r of g.receitas) if (norm(r.produto) === norm(l.produto)) reg.push(linha(l.data, r.item, -r.quantidade * l.quantidade, `Usado na produção ${l.lote}`.trim()));
  }
  for (const v of g.vendas) if (norm(v.canal) === norm(g.listas.canais[1])) reg.push(linha(v.data, v.produto, v.quantidade, 'Já tinha saído em consignação'));
  return reg.filter(r => r.entrou || r.saiu);
}

function montarLivro(abas) {
  const ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"', rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const celula = (c, ref) => {
    if (!c || ((c.v === null || c.v === undefined || c.v === '') && !c.f && !c.s)) return '';
    const s = c.s ? ` s="${c.s}"` : '', f = c.f ? `<f>${escXml(c.f)}</f>` : '';
    if (c.v === null || c.v === undefined || (c.v === '' && !f)) return `<c r="${ref}"${s}/>`;
    if (typeof c.v === 'number') return `<c r="${ref}"${s}>${f}<v>${c.v}</v></c>`;
    return f ? `<c r="${ref}"${s} t="str">${f}<v>${escXml(c.v)}</v></c>` : `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${escXml(c.v)}</t></is></c>`;
  };
  const folha = (linhas, larg) => `${CAB}<worksheet ${ns}><cols>${larg.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${
    linhas.map((l, r) => `<row r="${r + 1}">${l.map((c, k) => celula(c, colLetra(k + 1) + (r + 1))).join('')}</row>`).join('')}</sheetData></worksheet>`;
  const borda = '<border><left style="thin"><color rgb="FFD6D1C0"/></left><right style="thin"><color rgb="FFD6D1C0"/></right><top style="thin"><color rgb="FFD6D1C0"/></top><bottom style="thin"><color rgb="FFD6D1C0"/></bottom></border>';
  const cor = c => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/></patternFill></fill>`;
  const xf = (num, fonte, fundo, b = 1) => `<xf numFmtId="${num}" fontId="${fonte}" fillId="${fundo}" borderId="${b}" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>`;
  const estilos = `${CAB}<styleSheet ${ns}><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;R$&quot;\\ #,##0.00"/></numFmts><fonts count="4"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><sz val="11"/><color rgb="FF0000FF"/><name val="Calibri"/></font><font><b/><sz val="16"/><color rgb="FFC0392B"/><name val="Calibri"/></font></fonts><fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${cor('C0392B')}${cor('FFF9E5')}${cor('EFEFEF')}</fills><borders count="2"><border/>${borda}</borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="8"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>${xf(0, 1, 2)}${xf(0, 2, 3)}${xf(14, 2, 3)}${xf(164, 2, 3)}${xf(0, 0, 4)}${xf(0, 3, 0, 0)}${xf(164, 0, 4)}</cellXfs></styleSheet>`;
  return criarZip([
    ['[Content_Types].xml', `${CAB}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${abas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${CAB}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${CAB}<workbook ${ns} xmlns:r="${rel}"><sheets>${abas.map(([n], i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${CAB}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${abas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId99" Type="${rel}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', estilos],
    ...abas.map(([, l, w], i) => [`xl/worksheets/sheet${i + 1}.xml`, folha(l, w)]),
  ]);
}

export function csvCanais(g, periodo) {
  const br = d => d.split('-').reverse().join('/'), num = n => String(n).replace('.', ',');
  const q = s => { const t = /^[=+\-@]/.test(s) ? "'" + s : s; return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const v = R.vendasNoPeriodo(g, periodo.ini, periodo.fim), base = [q(g.nome), br(periodo.ini), br(periodo.fim)];
  const linhas = [['Empreendimento', 'Início', 'Fim', 'Canal', 'Quantidade', 'Valor (R$)'],
    ...v.canais.map(c => [...base, q(c.canal), num(c.quantidade), c.valor.toFixed(2).replace('.', ',')]),
    [...base, 'TOTAL', num(v.quantidade), v.total.toFixed(2).replace('.', ',')]];
  return new Blob(['\ufeff' + linhas.map(l => l.join(';')).join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
}
