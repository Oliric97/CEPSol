// Testes automáticos das regras (seções 6, 13 e 15 do briefing). Abra testes.html pelo servidor local.
import * as R from './regras.js';
import { Livro, abrirZip, lerArquivo, inflar } from './xlsx.js';
import { lerPlanilha, exportarPlanilha, csvCanais } from './planilha.js';
import { gerarBackup, lerBackup, precisaBackup } from './backup.js';
import { relatorioPdf } from './relatorio.js';

const testes = [], teste = (nome, fn) => testes.push([nome, fn]);
const igual = (a, b, o = '') => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error(`${o} esperado ${y}, veio ${x}`); };
const falha = async (fn, parte) => { let e; try { await fn(); } catch (x) { e = x; } if (!e) throw new Error('devia dar erro'); if (!e.message.includes(parte)) throw new Error(`mensagem: ${e.message}`); };
const HOJE = '2026-12-10', PER = { ini: '2026-12-01', fim: '2026-12-31' };
const modelo = async () => (await fetch('modelos/completo.xlsx')).arrayBuffer();
const modeloLite = async () => (await fetch('modelos/lite.xlsx')).arrayBuffer();
const id = l => l.map(x => ({ id: R.novoId(), ...x }));

export function casoMel() {
  const g = R.novoGrupo('Casa de Mel Vale da Serra');
  const it = (categoria, nome, unidade, minimo) => ({ categoria, nome, unidade, minimo, prazo: null, fornecedor: '' });
  g.itens = id([it('Insumo', 'Mel', 'kg', 6), it('Embalagem', 'Pote vidro 300 g', 'un', 30), it('Embalagem', 'Tampa dourada', 'un', 30), it('Rótulo', 'Rótulo Mel 300 g', 'un', 30), it(R.PRODUTO, 'Mel 300 g', 'un', 8)]);
  g.receitas = id([['Mel', 0.3], ['Pote vidro 300 g', 1], ['Tampa dourada', 1], ['Rótulo Mel 300 g', 1]].map(([item, quantidade]) => ({ produto: 'Mel 300 g', item, quantidade })));
  const mv = (item, quantidade, tipo = 'Entrada', motivo = 'Compra') => ({ data: '2026-12-01', item, tipo, motivo, quantidade, custo: null, obs: '' });
  g.movimentos = id([mv('Mel', 20), mv('Pote vidro 300 g', 100), mv('Tampa dourada', 100), mv('Rótulo Mel 300 g', 60), mv('Mel 300 g', 15, 'Saída', R.CONSIGNACAO)]);
  g.producao = id([{ data: '2026-12-02', lote: '021226', produto: 'Mel 300 g', quantidade: 40, perdas: 1, quem: '', obs: '', validade: 30 }]);
  const vd = (canal, quantidade, pagamento) => ({ data: '2026-12-05', canal, produto: 'Mel 300 g', quantidade, valor: 25, pagamento, obs: '' });
  g.vendas = id([vd('Feiras e eventos', 10, 'PIX'), vd('Loja Cesol (Empório Meu Sertão)', 15, R.FIADO)]);
  g.pedidos = id([{ numero: '1', data: '2026-12-08', cliente: 'Escola', produto: 'Mel 300 g', quantidade: 30, valor: 25, entrega: '2026-12-20', pago: 'Não', entregue: 'Não' }]);
  return g;
}
export function casoLite() {
  const g = casoMel(); g.modo = 'lite'; g.receitas = []; g.producao = [];
  const mv = (item, quantidade, tipo = 'Entrada') => ({ data: '2026-12-01', item, tipo, motivo: '', quantidade, custo: null, obs: '', lite: true });
  g.movimentos = id([mv('Mel', 20), mv('Mel', 12, 'Saída'), mv('Pote vidro 300 g', 100), mv('Pote vidro 300 g', 40, 'Saída'), mv('Tampa dourada', 100), mv('Tampa dourada', 40, 'Saída'), mv('Rótulo Mel 300 g', 60), mv('Rótulo Mel 300 g', 40, 'Saída'), mv('Mel 300 g', 39)]);
  g.vendas = id([{ data: '2026-12-05', canal: 'Feiras e eventos', produto: 'Mel 300 g', quantidade: 10, valor: 25, pagamento: '', obs: '', lite: true }, { data: '2026-12-05', canal: R.COMPRA_A_VISTA, produto: 'Mel 300 g', quantidade: 15, valor: 25, pagamento: R.FIADO, obs: '', lite: true }]);
  return g;
}
const resumo = c => c.itens.map(i => [i.nome, i.saldo, i.status, i.acao]);
const ESPERADO = [['Mel', 8, 'ATENÇÃO', 'Programar reposição'], ['Pote vidro 300 g', 60, 'OK', ''], ['Tampa dourada', 60, 'OK', ''], ['Rótulo Mel 300 g', 20, 'REPOR', 'Comprar agora'], ['Mel 300 g', 14, 'OK', '']];

teste('Seção 13: saldos e situação', () => igual(resumo(R.calcular(casoMel(), HOJE)), ESPERADO));
teste('Seção 13: vendas do mês', () => {
  const v = R.vendasNoPeriodo(casoMel(), PER.ini, PER.fim);
  igual([v.total, v.canais.filter(c => c.valor).map(c => [c.canal, c.valor])], [625, [['Loja Cesol (Empório Meu Sertão)', 375], ['Feiras e eventos', 250]]]);
});
teste('Seção 13: calculadora para 40', () => {
  const g = casoMel(), r = R.calculadora(g, R.calcular(g, HOJE), 'Mel 300 g', 40);
  igual([r.linhas.map(l => [l.precisa, l.falta]), r.cobre, r.maximo], [[[12, 4], [40, 0], [40, 0], [40, 20]], false, 20]);
});
teste('Seção 13: lote e pedido', () => {
  const c = R.calcular(casoMel(), HOJE), l = c.lotes[0], p = c.pedidos[0];
  igual([l.restante, l.vence, l.situacao, p.estoque, p.cobre, p.situacao], [14, '2027-01-01', 'Vence em breve', 14, 'Produzir', 'Em andamento']);
});
teste('Seção 15: caso do Lite', () => {
  const g = casoLite(), c = R.calcular(g, HOJE), v = R.vendasNoPeriodo(g, PER.ini, PER.fim);
  igual(resumo(c), ESPERADO); igual([v.total, c.aReceber, c.pedidos[0].cobre], [625, 375, 'Produzir']);
  igual(v.canais.filter(x => x.valor).map(x => [x.canal, x.valor]), [['Feira ou evento', 250], ['Loja Cesol', 375]]);
});
teste('Limites da situação do item', () => igual([[6, 6], [6.1, 6], [9, 6], [9.01, 6], [0, null], [1, null]].map(([s, m]) => R.statusItem(s, m, 0.5, 'completo')), ['REPOR', 'ATENÇÃO', 'ATENÇÃO', 'OK', 'REPOR', 'OK']));
teste('Lite sem mínimo', () => igual([R.statusItem(0, null, 0.5, 'lite'), R.statusItem(0, 0, 0.5, 'lite')], ['SEM MÍNIMO', 'REPOR']));
teste('Situação dos pedidos', () => {
  const p = (entrega, entregue = 'Não', pago = 'Não') => R.situacaoPedido({ entrega, entregue, pago }, HOJE);
  igual([p('2026-12-09'), p('2026-12-10'), p('2026-12-12'), p('2026-12-13'), p(null), p('2026-12-01', 'Sim'), p('2026-12-01', 'Sim', 'Parcial'), p('2026-12-01', 'Sim', 'Sim')],
    ['ATRASADO', 'Entrega próxima', 'Entrega próxima', 'Em andamento', 'Em andamento', 'Falta receber', 'Falta receber', 'Concluído']);
});
teste('Lote mais antigo sai primeiro', () => {
  const g = casoMel(), l = g.producao[0]; g.producao.push({ ...l, id: 'b', data: '2026-12-08', lote: 'B', quantidade: 10, perdas: 0, validade: null });
  igual(R.calcular(g, HOJE).lotes.map(x => [x.restante, x.situacao]), [[14, 'Vence em breve'], [10, '']]);
  g.vendas.push({ ...g.vendas[0], id: 'v', quantidade: 20 });
  igual(R.calcular(g, HOJE).lotes.map(x => [x.restante, x.situacao]), [[0, 'Sem saldo no lote'], [4, '']]);
});
teste('Compra à vista da Loja Cesol baixa o estoque; consignação não', () => {
  const g = casoMel(); g.vendas[1].canal = R.COMPRA_A_VISTA;
  igual(R.calcular(g, HOJE).porNome.get('mel 300 g').saldo, -1);
});
teste('Lite para Completo: saldo igual, textos completos', () => {
  const g = casoLite(), antes = R.calcular(g, HOJE).itens.map(i => i.saldo); R.migrarParaCompleto(g, 'PIX');
  igual(R.calcular(g, HOJE).itens.map(i => i.saldo), antes);
  igual([g.modo, g.movimentos[0].motivo, g.movimentos[0].obs, g.vendas.map(v => v.pagamento)], ['completo', R.AJUSTE, 'migrado do Lite', ['PIX', R.FIADO]]);
});
teste('Números e datas em português', () => {
  igual(['2,5', '1.250,00', 'R$ 25,00', '1.500', '2.5', '', ' 7 '].map(R.lerNumero), [2.5, 1250, 25, 1500, 2.5, null, 7]);
  igual(['abc', '1,2,3', '12kg'].map(x => Number.isNaN(R.lerNumero(x))), [true, true, true]);
  igual([R.serialParaISO(46357), R.isoParaSerial('2026-12-01'), R.dataValida('2026-02-30'), R.dataValida('2028-02-29')], ['2026-12-01', 46357, false, true]);
  igual([R.mesDe('2026-01-31', -1), R.mesDe('2028-02-10')], [{ ini: '2025-12-01', fim: '2025-12-31' }, { ini: '2028-02-01', fim: '2028-02-29' }]);
});
const limpo = l => l.map(({ id: _, lite, ...x }) => x);
teste('Planilha completa: exporta, importa e nada muda', async () => {
  const g = casoMel(), r = await lerPlanilha(await (await exportarPlanilha(g, R.calcular(g, HOJE), PER, await modelo())).arrayBuffer());
  igual([r.erros, r.avisos, r.nome, r.versao, r.params, r.exemplo], [[], [], g.nome, '1.0', g.params, true]);
  for (const t of ['itens', 'receitas', 'movimentos', 'producao', 'vendas', 'pedidos']) igual(r.dados[t].map(x => Object.entries(x).filter(([k]) => k !== 'id').sort()), limpo(g[t]).map(x => Object.entries(x).sort()), t);
  igual(r.listas, g.listas);
  const n = R.acrescentarNovos(g, r.dados); igual(Object.values(n).map(l => l.length), [0, 0, 0, 0, 0, 0], 'repetidos');
});
teste('Planilha completa: fórmulas continuam no arquivo', async () => {
  const g = casoMel(), b = await (await exportarPlanilha(g, R.calcular(g, HOJE), PER, await modelo())).arrayBuffer();
  const conta = async x => { const l = await Livro.abrir(x), r = []; for (const a of l.abas) r.push((await l.folha(a.nome)).texto().split('<f').length - 1); return r; };
  igual(await conta(b), await conta(await modelo()));
});
teste('Planilha Lite: exporta, importa e o saldo não muda', async () => {
  const g = casoLite(), c = R.calcular(g, HOJE), r = await lerPlanilha(await (await exportarPlanilha(g, c, PER, await modeloLite())).arrayBuffer());
  igual([r.erros, r.modelo, r.nome], [[], 'lite', g.nome]);
  igual(R.calcular({ ...g, ...r.dados }, HOJE).itens.map(i => [i.nome, i.saldo, i.status]), c.itens.map(i => [i.nome, i.saldo, i.status]));
  igual(Object.values(R.acrescentarNovos(g, r.dados, true)).map(l => l.length), [0, 0, 0, 0, 0, 0]);
});
teste('Completo visto e exportado no Lite mantém o saldo', async () => {
  const g = casoMel(); g.modo = 'lite'; const c = R.calcular(g, HOJE), r = await lerPlanilha(await (await exportarPlanilha(g, c, PER, await modeloLite())).arrayBuffer());
  igual(R.calcular({ ...R.novoGrupo('x', 'lite'), ...r.dados }, HOJE).itens.map(i => i.saldo), c.itens.map(i => i.saldo));
});
teste('Lite acima do espaço do modelo: planilha simples, sem perder nada', async () => {
  const g = casoLite(); g.movimentos[0].quantidade = 2000;
  while (g.vendas.length < 520) g.vendas.push({ ...g.vendas[0], quantidade: 0.01 });
  const c = R.calcular(g, HOJE), r = await lerPlanilha(await (await exportarPlanilha(g, c, PER, await modeloLite())).arrayBuffer());
  igual([r.erros, r.dados.vendas.length], [[], 520]); igual(R.calcular({ ...g, ...r.dados }, HOJE).itens.map(i => i.saldo), c.itens.map(i => i.saldo));
});
teste('Modelo Lite: vem em branco e guarda as fórmulas ao exportar', async () => {
  const r = await lerPlanilha(await modeloLite()); igual([r.erros, r.nome, r.versao, Object.values(r.dados).map(l => l.length)], [[], '', 'ProdSol Lite 1.0', [0, 0, 0, 0, 0, 0]]);
  const g = casoLite(), b = await (await exportarPlanilha(g, R.calcular(g, HOJE), PER, await modeloLite())).arrayBuffer();
  const conta = async x => { const l = await Livro.abrir(x), n = []; for (const a of l.abas) n.push((await l.folha(a.nome)).texto().split('<f').length - 1); return n; };
  igual(await conta(b), await conta(await modeloLite()));
});
async function comErro(fn) { const l = await Livro.abrir(await modelo()); await fn(l); return (await l.salvar()).arrayBuffer(); }
teste('Importar: erros dizem a aba e a linha', async () => {
  const b = await comErro(async l => {
    const i = await l.folha('ITENS'), m = await l.folha('MOVIMENTOS'), v = await l.folha('VENDAS');
    i.por('A5', 'Insumo'); i.por('B5', 'Açúcar'); i.por('C5', 'kg'); i.por('D5', '2,5'); i.por('A6', 'Coisa'); i.por('B6', 'AÇÚCAR ');
    m.por('A5', '05/12/2026'); m.por('B5', 'Acucar'); m.por('C5', 'Entrada'); m.por('E5', 'dez'); m.por('A6', '31/02/2026'); m.por('B6', 'açúcar'); m.por('C6', 'Entrou'); m.por('E6', -3);
    v.por('A5', 46357); v.por('B5', 'Internet'); v.por('C5', 'Açúcar'); v.por('D5', 1); v.por('G5', 'Cheque');
  });
  const r = await lerPlanilha(b);
  igual(r.erros.map(e => `${e.aba} ${e.linha}`), ['ITENS 6', 'ITENS 6', 'MOVIMENTOS 5', 'MOVIMENTOS 5', 'MOVIMENTOS 6', 'MOVIMENTOS 6', 'MOVIMENTOS 6', 'VENDAS 5', 'VENDAS 5']);
  igual(r.dados.itens[0].minimo, 2.5);
});
teste('Importar: versão desconhecida, arquivo errado e sem versão', async () => {
  await falha(async () => lerPlanilha(await comErro(async l => (await l.folha('LEIA-ME')).por('B3', '9.0'))), 'não conhece');
  await falha(() => lerPlanilha(new TextEncoder().encode('não sou planilha').buffer), 'Não consegui abrir');
  const r = await lerPlanilha(await modelo()); igual([r.erros, r.avisos.length, r.dados.itens.length], [[], 1, 0]);
});
teste('Descompactador de reserva dá o mesmo resultado', async () => {
  for (const [n, a] of await abrirZip(await modelo())) if (a.metodo === 8) {
    const x = inflar(a.dados, a.tam), y = await lerArquivo(a);
    if (x.length !== y.length || x.some((b, i) => b !== y[i])) throw new Error(n);
  }
});
teste('Backup: vai e volta, sem a senha', () => {
  const g = { ...casoMel(), senha: { sal: 'segredo' } }, t = gerarBackup(g), b = lerBackup(t).grupo;
  if (t.includes('segredo')) throw new Error('senha no backup');
  igual(R.calcular(b, HOJE).itens.map(i => i.saldo), R.calcular(g, HOJE).itens.map(i => i.saldo));
});
teste('Backup estragado não entra', async () => {
  await falha(() => lerBackup('oi'), 'não é um backup');
  const j = JSON.parse(gerarBackup(casoMel())); j.grupo.vendas[0].quantidade = 'x'; await falha(() => lerBackup(JSON.stringify(j)), 'defeito');
});
teste('Lembrete semanal de backup', () => {
  const g = casoMel(), p = (feito, agora) => { g.backupEm = feito; return precisaBackup(g, new Date(agora)); };
  // 11/12/2026 é sexta-feira.
  igual([p('2026-12-08T12:00', '2026-12-10T12:00'), p('2026-12-08T12:00', '2026-12-11T12:00'), p('2026-12-11T12:00', '2026-12-17T12:00'), p('2026-12-11T12:00', '2026-12-18T12:00')], [false, true, false, true]);
});
teste('PDF e CSV', async () => {
  const g = casoMel(), c = R.calcular(g, HOJE), p = await relatorioPdf(g, c, PER).text(), s = await csvCanais(g, PER).text();
  if (!p.startsWith('%PDF-1.4') || !p.includes('625,00')) throw new Error('pdf');
  if (!s.includes(';TOTAL;25;625,00') || !s.includes('Feiras e eventos;10;250,00')) throw new Error(s);
});

const l = document.getElementById('l'); let ruins = 0;
for (const [nome, fn] of testes) {
  let e = null;
  try { await fn(); } catch (x) { e = x; ruins++; console.error(nome, x); }
  const d = document.createElement('p'); d.textContent = e ? `✗ ${nome}: ${e.message}` : `✓ ${nome}`; if (e) d.className = 'erro'; l.append(d);
}
document.getElementById('r').textContent = ruins ? `${ruins} de ${testes.length} testes falharam` : `${testes.length} testes passaram`;
