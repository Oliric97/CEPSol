// Telas do app.
import * as R from './regras.js';
import * as B from './banco.js';
import { h, por, num, rs, br, plural, aviso, janela, janelaForm, perguntar, formulario, arquivoPronto } from './ui.js';
import { lerPlanilha, exportarPlanilha, csvCanais, ErroPlanilha } from './planilha.js';
import { relatorioPdf } from './relatorio.js';
import { gerarBackup, lerBackup, precisaBackup } from './backup.js';

const $ = id => document.getElementById(id), { norm } = R;
let grupos = [], g = null, calc = null, periodo = R.mesDe(R.hojeISO());
let filtro = 'Todos', filtroHist = '', leitura = null, lembreteFechado = false, telaAnterior = '';
const lite = () => g.modo === 'lite';

const IC = {
  painel: 'M3 11l9-8 9 8v9H3z', estoque: 'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10', producao: 'M4 20V9l6 4V9l6 4V5h4v15z',
  vendas: 'M4 20h16M7 16v-5M12 16V6M17 16v-8', pedidos: 'M6 4h12v16H6zM9 9h6M9 13h6', importar: 'M12 16V4M7 9l5-5 5 5M5 20h14',
  exportar: 'M12 4v12M7 11l5 5 5-5M5 20h14', sair: 'M9 4H5v16h4M16 8l4 4-4 4M20 12H9', ajustes: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 5v4M8 15v4',
};
const ic = n => h`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${IC[n]}"/></svg>`;
const COR = { REPOR: 'r', 'ATENÇÃO': 'y', OK: 'g', 'SEM MÍNIMO': 'n', ATRASADO: 'r', 'Entrega próxima': 'y', 'Falta receber': 'y', 'Em andamento': 'n', 'Concluído': 'g', VENCIDO: 'r', 'Vence em breve': 'y', 'No prazo': 'g', 'Sem saldo no lote': 'n' };
const etq = s => (s ? h`<span class="st ${COR[s] || 'n'}">${s}</span>` : '');
const vazio = t => h`<p class="vazio">${t}</p>`;
const textoVence = d => (d < 0 ? `Venceu há ${plural(-d, 'dia', 'dias')}` : d === 0 ? 'Vence hoje' : `Vence em ${plural(d, 'dia', 'dias')}`);
const qtd = (n, nome) => `${num(n)} ${calc.porNome.get(norm(nome))?.unidade || ''}`.trim();
const nomesItens = () => g.itens.map(i => i.nome).sort((a, b) => a.localeCompare(b, 'pt-BR'));
const produtos = () => g.itens.filter(i => i.categoria === R.PRODUTO).map(i => i.nome).sort((a, b) => a.localeCompare(b, 'pt-BR'));
const consignado = canal => !lite() && norm(canal) === norm(g.listas.canais[1]);
const porData = l => l.map((x, i) => [x, i]).sort(([a, i], [b, j]) => (b.data || '').localeCompare(a.data || '') || j - i).map(([x]) => x);

// ---------- dados ----------
// Relê do aparelho antes de gravar: com o app aberto em duas janelas, uma não apaga o que a outra salvou.
let fila = Promise.resolve();
function mudar(fn, msg) {
  const id = g.id;
  const passo = fila.then(async () => {
    const novo = (await B.listarGrupos()).find(x => x.id === id);
    if (!novo) throw new Error('grupo apagado');
    fn(novo);
    await B.salvarGrupo(novo);
    if (g?.id === id) { g = novo; atualizar(); if (msg) aviso(msg); }
  });
  fila = passo.catch(() => {});
  return passo;
}
const tentar = p => p.catch(e => { console.error(e); aviso('Não consegui salvar. Veja se o celular tem espaço livre e tente de novo.'); });
function guardar(n, tabela, id, dados) {
  const i = id ? n[tabela].findIndex(x => x.id === id) : -1;
  if (tabela === 'producao') {
    // Os lotes ficam na ordem da data: a conta de "ainda em estoque" depende disso.
    const antigo = i >= 0 ? n.producao[i] : null;
    if (antigo && antigo.data === dados.data) { n.producao[i] = { ...antigo, ...dados }; return; }
    if (antigo) n.producao.splice(i, 1);
    const p = n.producao.findIndex(l => l.data > dados.data);
    n.producao.splice(p < 0 ? n.producao.length : p, 0, { id: id || R.novoId(), ...antigo, ...dados });
  } else if (i >= 0) n[tabela][i] = { ...n[tabela][i], ...dados };
  else n[tabela].push({ id: R.novoId(), ...dados });
}
async function apagar(tabela, id, oque) {
  if (!await perguntar(`Apagar ${oque}?`, 'O saldo volta a ser como era antes. Não dá para desfazer.', 'Apagar', 'Cancelar', true)) return false;
  await tentar(mudar(n => { n[tabela] = n[tabela].filter(x => x.id !== id); }, 'Apagado.'));
  return true;
}
// Contas como se este lançamento não existisse (para corrigir sem contar duas vezes).
const calcSem = (tabela, id) => (id ? R.calcular({ ...g, [tabela]: g[tabela].filter(x => x.id !== id) }) : calc);
async function passaDoSaldo(c, nome, quantidade) {
  const it = c.porNome.get(norm(nome));
  if (!it || quantidade <= it.saldo) return true;
  return perguntar('Tem menos no estoque', `O estoque de ${nome} é ${num(it.saldo)} ${it.unidade} e você quer tirar ${num(quantidade)}. O saldo vai ficar negativo. Salvar assim mesmo?`, 'Salvar assim mesmo', 'Voltar e corrigir');
}

// ---------- navegação ----------
const TELAS = {
  painel: ['', telaPainel], estoque: ['Estoque', telaEstoque], historico: ['Entradas e saídas', telaHistorico, 'estoque'],
  producao: ['Produção', telaProducao, null, 1], receitas: ['Receitas', telaReceitas, 'producao', 1], calculadora: ['Calculadora', telaCalculadora, 'producao', 1],
  lotes: ['Lotes e validade', telaLotes, 'producao', 1], vendas: ['Vendas', telaVendas], pedidos: ['Pedidos', telaPedidos],
  dados: ['Dados', telaDados, 'painel'], importar: ['Importar planilha', telaImportar, 'dados'], ajustes: ['Ajustes', telaAjustes, 'dados'],
};
const rota = () => { const r = location.hash.slice(2); return TELAS[r] && !(lite() && TELAS[r][3]) ? r : 'painel'; };
const ir = r => { if (location.hash === '#/' + r) atualizar(); else location.hash = '#/' + r; };

function atualizar() {
  if (!g) return telaEntrada();
  calc = R.calcular(g);
  const r = rota(), [titulo, fn, pai] = TELAS[r];
  por($('topo'), r === 'painel'
    ? h`<div><h1>${g.nome}</h1><p>${lite() ? 'Modo Lite' : 'Modo Completo'} · ${br(calc.hoje)}</p></div><a href="#/dados">Dados</a>`
    : h`<div><h1>${titulo}</h1><p>${g.nome}</p></div>${pai ? h`<a href="#/${pai}">Voltar</a>` : ''}`);
  const abas = [['painel', 'Painel'], ['estoque', 'Estoque'], ['producao', 'Produção'], ['vendas', 'Vendas'], ['pedidos', 'Pedidos']].filter(a => !(lite() && a[0] === 'producao'));
  $('abas').hidden = false;
  por($('abas'), h`${abas.map(([k, n]) => h`<a href="#/${k}" ${r === k || pai === k ? h`aria-current="page"` : ''}>${ic(k)}<span>${n}</span></a>`)}`);
  document.title = `${titulo || g.nome} · CEPSol`;
  if (r !== 'importar') leitura = null;
  fn($('tela'));
  if (r !== telaAnterior) { telaAnterior = r; scrollTo(0, 0); $('tela').focus({ preventScroll: true }); }
}
addEventListener('hashchange', () => { document.querySelectorAll('dialog[open]').forEach(d => d.close()); atualizar(); });
// O dia pode virar com o app aberto.
document.addEventListener('visibilitychange', () => { if (!document.hidden && g && calc && calc.hoje !== R.hojeISO() && !document.querySelector('dialog[open]')) atualizar(); });

// ---------- entrada ----------
const topoSimples = (t, s) => { por($('topo'), h`<div><h1>${t}</h1><p>${s}</p></div>`); $('abas').hidden = true; document.title = 'CEPSol'; };
function telaEntrada() {
  calc = null; telaAnterior = '';
  if (!grupos.length) return telaCriar();
  topoSimples('CEPSol', 'Produção e estoque');
  const op = grupos.map(x => [x.id, x.nome]);
  por($('tela'), h`<div class="card"><h2>Entrar</h2><div class="fx"></div></div><div class="bots">
    <button class="bt sec" data-a="criar">Cadastrar outro empreendimento</button><button class="lk" data-a="esqueci">Esqueci a senha</button></div>`);
  let erros = 0;
  formulario($('tela').querySelector('.fx'), {
    campos: [...(op.length > 1 ? [{ n: 'id', r: 'Empreendimento', t: 'lista', op, v: localStorage.ultimo && op.some(o => o[0] === localStorage.ultimo) ? localStorage.ultimo : '' }] : []),
      { n: 'senha', r: op.length > 1 ? 'Senha' : `Senha de ${op[0][1]}`, t: 'senha', auto: 'current-password' }],
    botao: 'Entrar',
    async salvar(v) {
      const alvo = grupos.find(x => x.id === (v.id || op[0][0]));
      if (erros >= 5) await new Promise(ok => setTimeout(ok, 3000));
      if (!await B.conferirSenha(v.senha, alvo.senha)) { erros++; return 'A senha não está certa. Tente de novo.'; }
      entrar(alvo);
    },
  });
}
function entrar(x) {
  g = x; localStorage.ultimo = x.id; filtro = 'Todos'; filtroHist = ''; lembreteFechado = false; periodo = R.mesDe(R.hojeISO());
  B.pedirArmazenamentoFixo();
  if (g.novo) telaPrimeiros(); else ir('painel');
}
const camposSenha = [{ n: 'senha', r: 'Crie uma senha', t: 'senha', auto: 'new-password', ajuda: 'Pelo menos 4 letras ou números. Anote em lugar seguro.' }, { n: 'senha2', r: 'Repita a senha', t: 'senha', auto: 'new-password' }];
const senhaRuim = v => (v.senha.length < 4 ? 'A senha precisa ter pelo menos 4 letras ou números.' : v.senha !== v.senha2 ? 'As duas senhas estão diferentes.' : '');
function telaCriar() {
  topoSimples('CEPSol', 'Produção e estoque');
  por($('tela'), h`<div class="card"><h2>Cadastrar empreendimento</h2><p class="mut">Os dados ficam guardados só neste aparelho.</p><div class="fx"></div></div>
    <div class="bots"><button class="bt sec" data-a="restaurarNovo">Já tenho um arquivo de backup</button>${grupos.length ? h`<button class="lk" data-a="entrada">Voltar</button>` : ''}</div>`);
  formulario($('tela').querySelector('.fx'), {
    campos: [{ n: 'nome', r: 'Nome do empreendimento', max: 80 }, ...camposSenha], botao: 'Continuar',
    async salvar(v) {
      if (grupos.some(x => norm(x.nome) === norm(v.nome))) return 'Já existe um empreendimento com este nome neste aparelho.';
      const ruim = senhaRuim(v);
      if (ruim) return ruim;
      const x = { ...R.novoGrupo(v.nome), senha: await B.criarSenha(v.senha), novo: true };
      await B.salvarGrupo(x); grupos = await B.listarGrupos();
      entrar(x);
    },
  });
}
const cartoesModo = h`<button class="escolha" data-a="modoInicial" data-x="lite"><b>Lite, o mais simples</b>Estoque, vendas e pedidos. Bom para começar ou para quem faz poucas coisas.</button>
  <button class="escolha" data-a="modoInicial" data-x="completo"><b>Completo</b>Tudo do Lite e mais produção, receitas, lotes com validade e consignação.</button>`;
function telaPrimeiros() {
  topoSimples(g.nome, 'Vamos começar');
  por($('tela'), h`<h2>Escolha o modo</h2>${cartoesModo}<p class="mut">Você pode mudar depois, sem perder nada.</p>
    <div class="card"><h2>Já usa a planilha?</h2><p class="mut">Traga os dados dela para o app. O modo é escolhido pela planilha.</p><button class="bt sec" data-a="importarInicial">${ic('importar')}Importar planilha</button></div>`);
}

// ---------- painel ----------
function telaPainel(el) {
  const v = R.vendasNoPeriodo(g, periodo.ini, periodo.fim), meses = R.ultimosMeses(g, calc.hoje), max = Math.max(...meses.map(m => m.valor), 1);
  const cats = [...new Set([...g.listas.categorias, ...g.itens.map(i => i.categoria)])].map(c => ({ c, l: calc.itens.filter(i => i.categoria === c) })).filter(x => x.l.length);
  const STS = [['REPOR', 'r'], ['ATENÇÃO', 'y'], ['OK', 'g'], ['SEM MÍNIMO', 'n']];
  const cartao = (n, t, cor, r, extra = '') => h`<a class="num ${n ? cor : ''} ${extra}" href="#/${r}"><b>${n}</b><span>${t}</span></a>`;
  const canais = v.canais.filter(c => c.valor || c.quantidade);
  por(el, h`
    ${precisaBackup(g) && !lembreteFechado ? h`<div class="alerta"><p><b>Hora de guardar uma cópia</b></p><p>${g.backupEm ? `Seu último backup foi em ${br(R.isoDe(new Date(g.backupEm)))}.` : 'Você ainda não fez backup.'} Se o celular quebrar, sem a cópia os dados se perdem.</p>
      <div class="dois"><button class="bt peq" data-a="backup">Fazer agora</button><button class="bt sec peq" data-a="depois">Depois</button></div></div>` : ''}
    <div class="grade">${cartao(calc.itens.length, 'Itens cadastrados', '', 'estoque')}${cartao(calc.repor, 'Repor agora', 'r', 'estoque')}
      ${cartao(calc.emAtencao, 'Em atenção', 'y', 'estoque')}${cartao(calc.atrasados, 'Pedidos atrasados', 'r', 'pedidos')}
      ${cartao(calc.aEntregar, 'Pedidos a entregar', '', 'pedidos', lite() ? '' : 'largo')}${lite() ? h`<a class="num ${calc.aReceber ? 'y' : ''}" href="#/vendas"><b>${rs(calc.aReceber)}</b><span>A receber</span></a>` : ''}
      <a class="num largo g" href="#/vendas"><b>${rs(v.total)}</b><span>Vendido em ${nomePeriodo()}</span></a></div>
    <section class="card"><h2>Precisa de atenção</h2>${calc.atencao.length ? calc.atencao.slice(0, 10).map(i => h`<div class="linha"><div><h3>${i.nome}</h3><span class="mut">Tem ${num(i.saldo)} ${i.unidade} · mínimo ${num(i.minimo || 0)}</span></div><div class="dir">${etq(i.status)}<br><small>${i.acao}</small></div></div>`)
      : vazio(calc.itens.length ? 'Tudo certo! Nenhum item precisa de reposição.' : 'Cadastre seus itens na tela Estoque.')}
      ${calc.atencao.length > 10 ? h`<a class="bt sec" href="#/estoque">Ver todos (${calc.atencao.length})</a>` : ''}</section>
    <section class="card"><h2>Pedidos para olhar</h2>${calc.pedidosAlerta.length ? calc.pedidosAlerta.slice(0, 8).map(p => h`<div class="linha"><div><h3>${p.cliente}</h3><span class="mut">${qtd(p.quantidade, p.produto)} de ${p.produto}${p.entrega ? ` · entrega ${br(p.entrega)}` : ''}</span></div><div class="dir">${etq(p.situacao)}</div></div>`)
      : vazio('Nenhum pedido pendente de atenção.')}</section>
    ${lite() ? '' : h`<section class="card"><h2>Validade dos lotes</h2>${calc.lotesAlerta.length ? calc.lotesAlerta.slice(0, 8).map(l => h`<div class="linha"><div><h3>${l.produto}</h3><span class="mut">Lote ${l.lote || 'sem número'} · restam ${qtd(l.restante, l.produto)}</span></div><div class="dir"><span class="st ${COR[l.situacao]}">${textoVence(l.dias)}</span></div></div>`)
      : vazio('Nenhum lote vencido ou perto de vencer.')}</section>`}
    <section class="card"><h2>Vendas por canal</h2>${canais.length ? canais.map(c => h`<div><div class="linha"><div>${c.canal}</div><b class="dir">${rs(c.valor)}</b></div><div class="barra"><i class="f-g" style="width:${v.total ? c.valor / v.total * 100 : 0}%"></i></div></div>`) : vazio('Nenhuma venda neste período.')}</section>
    <section class="card"><h2>Vendas nos últimos 6 meses</h2><div class="meses">${meses.map(m => h`<div><b>${m.valor ? num(Math.round(m.valor)) : ''}</b><span class="col"><i style="height:${m.valor / max * 100}%"></i></span>${MESES[+m.ini.slice(5, 7) - 1].slice(0, 3)}</div>`)}</div><p class="nota">Valores em reais.</p></section>
    ${cats.length ? h`<section class="card"><h2>Situação por categoria</h2><div class="legenda">${STS.filter(([s]) => calc.itens.some(i => i.status === s)).map(([s, c]) => h`<span><i class="f-${c}"></i>${s}: ${calc.itens.filter(i => i.status === s).length}</span>`)}</div>
      ${cats.map(({ c, l }) => { const n = STS.map(([s, k]) => [s, k, l.filter(i => i.status === s).length]).filter(x => x[2]);
        return h`<div><b>${lite() ? R.categoriaLite(c) : c}</b> <span class="mut">${n.map(([s, , q]) => `${q} ${s}`).join(' · ')}</span><div class="barra">${n.map(([, k, q]) => h`<i class="f-${k}" style="width:${q / l.length * 100}%"></i>`)}</div></div>`; })}</section>` : ''}`);
}
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
function nomePeriodo() {
  const m = R.mesDe(periodo.ini);
  return m.ini === periodo.ini && m.fim === periodo.fim ? `${MESES[+m.ini.slice(5, 7) - 1]} de ${m.ini.slice(0, 4)}` : `${br(periodo.ini)} a ${br(periodo.fim)}`;
}
const seletorPeriodo = () => h`<div class="per"><button class="sq" data-a="mes" data-x="-1" aria-label="Mês anterior">‹</button><button class="meio" data-a="datas">${nomePeriodo()}</button><button class="sq" data-a="mes" data-x="1" aria-label="Próximo mês">›</button></div>`;

// ---------- estoque ----------
const barra = i => { const min = i.minimo || 0; return h`<div class="barra"><i class="f-${COR[i.status]}" style="width:${min ? Math.max(0, Math.min(100, i.saldo / (min * 2) * 100)) : i.saldo > 0 ? 100 : 0}%"></i></div>`; };
function telaEstoque(el) {
  const cats = [...new Set([...g.listas.categorias, ...g.itens.map(i => i.categoria)])], ops = [['Todos', 'Todos'], ['!', 'Precisa repor'], ...cats.map(c => [c, lite() ? R.categoriaLite(c) : c])];
  const l = calc.itens.filter(i => filtro === 'Todos' || (filtro === '!' ? i.status === 'REPOR' || i.status === 'ATENÇÃO' : i.categoria === filtro)).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  por(el, h`<div class="dois topo2"><button class="bt verde" data-a="mov" data-t="Entrada">+ Entrou</button><button class="bt" data-a="mov" data-t="Saída">− Saiu</button></div>
    <div class="chips" role="group" aria-label="Mostrar">${ops.map(([k, r]) => h`<button data-a="filtro" data-x="${k}" aria-pressed="${filtro === k}">${r}</button>`)}</div>
    ${l.length ? l.map(i => h`<div class="card"><button class="item" data-a="item" data-x="${i.id}"><div class="linha"><div><h3>${i.nome}</h3><span class="mut">${lite() ? R.categoriaLite(i.categoria) : i.categoria}</span></div><div class="dir">${etq(i.status)}</div></div>
      <span class="saldo">${num(i.saldo)}</span> <b>${i.unidade}</b>${barra(i)}<span class="mut">${i.minimo === null ? 'Sem mínimo' : `Mínimo: ${num(i.minimo)} ${i.unidade}`}${i.acao ? ` · ${i.acao}` : ''}</span></button>
      ${lite() ? h`<div class="dois"><button class="bt linhav peq" data-a="mov" data-t="Entrada" data-x="${i.id}">+ Entrou</button><button class="bt sec peq" data-a="mov" data-t="Saída" data-x="${i.id}">− Saiu</button></div>` : ''}</div>`)
      : vazio(g.itens.length ? 'Nenhum item aqui.' : 'Nenhum item cadastrado ainda. Comece cadastrando o que você usa e o que você vende.')}
    <div class="bots"><button class="bt ${g.itens.length ? 'sec' : ''}" data-a="novoItem">Cadastrar item</button><a class="bt sec" href="#/historico">Ver entradas e saídas</a></div>`);
}
function formItem(id) {
  const i = g.itens.find(x => x.id === id), cats = g.listas.categorias.map(c => [c, lite() ? R.categoriaLite(c) : c]);
  if (!i && g.itens.length >= R.LIMITES.itens) return aviso(`O app aceita até ${R.LIMITES.itens} itens.`);
  janelaForm(i ? 'Mudar item' : 'Cadastrar item', {
    campos: [{ n: 'nome', r: 'Nome', v: i?.nome, max: 80, dica: 'Exemplo: Mel 300 g' }, { n: 'categoria', r: 'O que é', t: 'botoes', op: cats, v: i?.categoria },
      { n: 'unidade', r: 'Conta em', t: 'lista', op: [...new Set([...g.listas.unidades, ...(i?.unidade ? [i.unidade] : [])])], v: i?.unidade },
      { n: 'minimo', r: 'Estoque mínimo', t: 'num', v: i?.minimo, vazio: true, ajuda: 'O app avisa quando chegar nesta quantidade.' },
      ...(i ? [] : [{ n: 'tem', r: 'Quanto você tem hoje', t: 'num', vazio: true }]),
      ...(lite() ? [] : [{ n: 'prazo', r: 'Demora quantos dias para repor', t: 'num', v: i?.prazo, vazio: true, mais: true }, { n: 'fornecedor', r: 'Onde compra', v: i?.fornecedor, vazio: true, mais: true }])],
    async salvar({ tem, ...v }) {
      if (g.itens.some(x => x.id !== id && norm(x.nome) === norm(v.nome))) return 'Já existe um item com este nome. Use um nome diferente.';
      await mudar(n => {
        guardar(n, 'itens', id, lite() && !i ? { prazo: null, fornecedor: '', ...v } : v);
        if (tem) n.movimentos.push({ id: R.novoId(), data: R.hojeISO(), item: v.nome, tipo: 'Entrada', motivo: lite() ? '' : R.AJUSTE, quantidade: tem, custo: null, obs: 'Estoque inicial', ...(lite() ? { lite: true } : {}) });
        if (i && i.nome !== v.nome) for (const t of ['receitas', 'movimentos', 'producao', 'vendas', 'pedidos']) for (const x of n[t]) for (const c of ['item', 'produto']) if (x[c] !== undefined && norm(x[c]) === norm(i.nome)) x[c] = v.nome;
      }, i ? 'Item atualizado.' : 'Item cadastrado.');
    },
    apagar: i && (async () => {
      if (['receitas', 'movimentos', 'producao', 'vendas', 'pedidos'].some(t => g[t].some(x => norm(x.item) === norm(i.nome) || norm(x.produto) === norm(i.nome)))) {
        aviso('Este item já tem lançamentos, por isso não pode ser apagado.'); return false;
      }
      return apagar('itens', id, i.nome);
    }),
  });
}
function verItem(id) {
  const i = calc.itens.find(x => x.id === id), l = (r, v) => (v ? h`<div class="linha"><div>${r}</div><b class="dir">${num(v)} ${i.unidade}</b></div>` : '');
  janela(i.nome, h`<div class="card">${etq(i.status)} <span class="mut">${i.acao}</span><p class="saldo">${num(i.saldo)} ${i.unidade}</p>${barra(i)}
    ${l('Entrou', i.entradas)}${l('Produzido', i.produzido)}${l('Saiu', i.saidas)}${l('Usado na produção', i.consumido)}${l('Vendido', i.vendido)}
    ${i.prazo ? h`<p class="nota">Demora ${plural(i.prazo, 'dia', 'dias')} para repor.</p>` : ''}${i.fornecedor ? h`<p class="nota">Onde compra: ${i.fornecedor}</p>` : ''}</div>
    <div class="dois"><button class="bt verde" data-a="mov" data-t="Entrada" data-x="${id}">+ Entrou</button><button class="bt" data-a="mov" data-t="Saída" data-x="${id}">− Saiu</button></div>
    <div class="bots"><button class="bt sec" data-a="histItem" data-x="${id}">Ver entradas e saídas</button><button class="bt sec" data-a="editItem" data-x="${id}">Mudar dados do item</button></div>`);
}
const SO_ENTRA = ['Compra', 'Fundo Rotativo Solidário', 'Doação recebida', 'Devolução (Empório/feira)'].map(norm), SO_SAI = ['Perda/vencimento', 'Doação', R.CONSIGNACAO].map(norm);
function formMov(tipo, item, id, ini = {}) {
  if (!g.itens.length) { aviso('Primeiro cadastre um item.'); return; }
  const m = id ? g.movimentos.find(x => x.id === id) : { ...ini }, sai = tipo === 'Saída', c = calcSem('movimentos', id);
  const motivos = g.listas.motivos.filter(x => !(sai ? SO_ENTRA : SO_SAI).includes(norm(x)) || x === m.motivo);
  janelaForm(id ? `Corrigir ${sai ? 'saída' : 'entrada'}` : sai ? 'O que saiu?' : 'O que entrou?', {
    campos: [{ n: 'item', r: 'Item', t: 'lista', op: nomesItens(), v: m.item || item },
      { n: 'quantidade', r: 'Quantidade', t: 'num', v: m.quantidade, positivo: true },
      ...(lite() ? [] : [{ n: 'motivo', r: 'Motivo', t: 'lista', op: motivos, v: m.motivo, vazio: !!id && !m.motivo }]),
      { n: 'data', r: 'Data', t: 'data', v: m.data || R.hojeISO() },
      ...(lite() || sai ? [] : [{ n: 'custo', r: 'Quanto custou cada um (R$)', t: 'num', v: m.custo, vazio: true, mais: true }]),
      { n: 'obs', r: 'Observação', v: m.obs, vazio: true, mais: !lite() }],
    previa(v) {
      const it = c.porNome.get(norm(v.item));
      if (!it) return null;
      const depois = R.arred(it.saldo + (sai ? -1 : 1) * (v.quantidade > 0 ? v.quantidade : 0)), st = R.statusItem(depois, it.minimo, g.params.margem, g.modo);
      return h`<div class="caixa"><p>Saldo: <b>${num(it.saldo)}</b>${v.quantidade > 0 ? h` → <b>${num(depois)} ${it.unidade}</b> ${etq(st)}` : ` ${it.unidade}`}</p>${norm(v.motivo) === norm(R.CONSIGNACAO) ? h`<p>O estoque baixa agora. Quando a loja vender, registre a venda no canal «${g.listas.canais[1]}»: ela não baixa de novo.</p>` : ''}</div>`;
    },
    async salvar(v) {
      if (sai && !await passaDoSaldo(c, v.item, v.quantidade)) return false;
      await mudar(n => guardar(n, 'movimentos', id, { ...(id ? {} : { motivo: '', custo: null, ...(lite() ? { lite: true } : {}) }), ...v, tipo }), id ? 'Corrigido.' : `${v.item}: ${sai ? 'saída' : 'entrada'} salva.`);
    },
    apagar: id && (() => apagar('movimentos', id, 'este lançamento')),
  });
}
function telaHistorico(el) {
  const l = porData(g.movimentos.filter(m => !filtroHist || norm(m.item) === norm(filtroHist)));
  por(el, h`<div class="campo"><label for="fh">Item</label><select id="fh"><option value="">Todos</option>${nomesItens().map(n => h`<option ${n === filtroHist ? 'selected' : ''}>${n}</option>`)}</select></div>
    <div class="card">${l.length ? l.slice(0, 200).map(m => h`<button class="item" data-a="editMov" data-x="${m.id}"><div class="linha"><div><h3>${m.item}</h3><span class="mut">${br(m.data)}${[m.motivo, m.obs].filter(Boolean).map(x => ` · ${x}`)}</span></div><b class="dir">${m.tipo === 'Entrada' ? '+' : '−'}${qtd(m.quantidade, m.item)}</b></div></button>`) : vazio('Nenhuma entrada ou saída.')}</div>
    <p class="nota">Toque em um lançamento para corrigir ou apagar.${l.length > 200 ? ' Aqui aparecem os 200 mais novos. Os outros estão na planilha exportada.' : ''}${lite() ? '' : ' O que foi usado na produção e vendido aparece nas telas Produção e Vendas.'}</p>`);
  $('fh').onchange = e => { filtroHist = e.target.value; atualizar(); };
}

// ---------- produção ----------
function defLote(id) {
  const l = id ? g.producao.find(x => x.id === id) : {}, c = calcSem('producao', id);
  const ultima = p => [...g.producao].reverse().find(x => norm(x.produto) === norm(p) && x.validade !== null)?.validade ?? null;
  const unico = !id && produtos().length === 1 ? produtos()[0] : '';
  return {
    campos: [{ n: 'produto', r: 'Produto', t: 'lista', op: produtos(), v: l.produto || unico }, { n: 'quantidade', r: 'Quantos fez', t: 'num', v: l.quantidade, positivo: true },
      { n: 'perdas', r: 'Quantos se perderam', t: 'num', v: l.perdas || null, vazio: true, ajuda: 'Quebrou, estragou ou não ficou bom.' },
      { n: 'validade', r: 'Validade, em dias', t: 'num', v: id ? l.validade : ultima(unico), vazio: true, ajuda: 'Deixe em branco se não vence.' },
      { n: 'data', r: 'Data', t: 'data', v: l.data || R.hojeISO() },
      { n: 'lote', r: 'Número do lote', v: l.lote, vazio: true, mais: true, ajuda: 'Se deixar em branco, o app cria com a data.' },
      { n: 'quem', r: 'Quem produziu', v: l.quem, vazio: true, mais: true }, { n: 'obs', r: 'Observação', v: l.obs, vazio: true, mais: true }],
    botao: id ? 'Salvar' : 'Salvar produção',
    aoMudar(n, v, definir) { if (n === 'produto' && !id) definir('validade', ultima(v.produto)); },
    previa(v) {
      if (!v.produto || !(v.quantidade > 0)) return null;
      const p = R.previaProducao(g, c, v.produto, v.quantidade, v.perdas || 0), ruins = p.usos.filter(u => u.abaixo);
      return h`<div class="caixa"><p><b>Entram ${qtd(Math.max(0, p.entra) || 0, v.produto)} de ${v.produto}</b></p>${p.usos.length ? h`<p>Vai ser descontado do estoque:</p>${p.usos.map(u => h`<div class="linha"><div>${u.item}<br><span class="mut">fica ${num(u.depois)} ${u.unidade}</span></div><b class="dir">−${num(u.precisa)} ${u.unidade}</b></div>`)}` : h`<p>Este produto está sem receita: nada será descontado. <a href="#/receitas">Criar receita</a></p>`}</div>
        ${ruins.length ? h`<div class="alerta"><p><b>Atenção:</b> ${ruins.map(u => (u.falta > 0 ? `falta ${num(u.falta)} ${u.unidade} de ${u.item}` : `${u.item} fica no mínimo ou abaixo`)).join('; ')}.</p></div>` : ''}`;
    },
    async salvar(v) {
      v.perdas = v.perdas || 0;
      if (v.perdas > v.quantidade) return 'As perdas não podem ser maiores que a quantidade feita.';
      const falta = R.previaProducao(g, c, v.produto, v.quantidade, v.perdas).usos.filter(u => u.falta > 0);
      if (falta.length && !await perguntar('Falta material', `Pelo estoque, falta ${falta.map(u => `${num(u.falta)} ${u.unidade} de ${u.item}`).join(', ')}. O saldo vai ficar negativo. Salvar assim mesmo?`, 'Salvar assim mesmo', 'Voltar e corrigir')) return false;
      if (!v.lote) {
        const base = v.data.slice(8) + v.data.slice(5, 7) + v.data.slice(2, 4), usado = x => g.producao.some(y => y.id !== id && norm(y.produto) === norm(v.produto) && y.lote === x);
        v.lote = base; for (let n = 2; usado(v.lote); n++) v.lote = `${base}-${n}`;
      }
      v.validade = v.validade === null ? null : Math.round(v.validade);
      await mudar(n => guardar(n, 'producao', id, v), `Lote ${v.lote} salvo.`);
    },
    apagar: id && (() => apagar('producao', id, `o lote ${l.lote}`)),
  };
}
function telaProducao(el) {
  const u = porData(g.producao).slice(0, 5);
  por(el, h`<div class="dois topo2"><a class="bt sec" href="#/calculadora">Calculadora</a><a class="bt sec" href="#/lotes">Lotes e validade</a></div>
    ${produtos().length ? h`<div class="card"><h2>O que você fez?</h2><div class="fx"></div></div>` : vazio('Para registrar a produção, cadastre primeiro um item do tipo «Produto acabado» na tela Estoque.')}
    <a class="bt sec" href="#/receitas">Receitas dos produtos</a>
    ${u.length ? h`<section class="card topo3"><h2>Últimas produções</h2>${u.map(l => h`<button class="item" data-a="editLote" data-x="${l.id}"><div class="linha"><div><h3>${l.produto}</h3><span class="mut">${br(l.data)} · lote ${l.lote}</span></div><b class="dir">${num(l.quantidade)}${l.perdas ? h`<br><small>${plural(l.perdas, 'perda', 'perdas')}</small>` : ''}</b></div></button>`)}</section>` : ''}`);
  const f = el.querySelector('.fx');
  if (f) formulario(f, defLote());
}
function telaReceitas(el) {
  por(el, h`<p class="mut">A receita diz quanto cada unidade gasta. Com ela, o app desconta o material sozinho.</p>${produtos().length ? produtos().map(p => {
    const l = g.receitas.filter(r => norm(r.produto) === norm(p));
    return h`<section class="card"><h2>${p}</h2><p class="mut">Para fazer 1 ${calc.porNome.get(norm(p)).unidade}:</p>${l.map(r => h`<button class="item" data-a="editRec" data-x="${r.id}"><div class="linha"><div>${r.item}</div><b class="dir">${qtd(r.quantidade, r.item)}</b></div></button>`)}
      ${l.length ? '' : vazio('Sem receita ainda.')}<button class="bt sec peq" data-a="novaRec" data-x="${p}">Colocar item na receita</button></section>`;
  }) : vazio('Cadastre um item do tipo «Produto acabado» na tela Estoque.')}<p class="nota">Mudar a receita muda também a conta das produções antigas, como na planilha.</p>`);
}
function formRec(produto, id) {
  const r = id ? g.receitas.find(x => x.id === id) : {}, p = r.produto || produto;
  janelaForm(`Receita de ${p}`, {
    campos: [{ n: 'item', r: 'Item usado', t: 'lista', op: nomesItens().filter(n => norm(n) !== norm(p)), v: r.item }, { n: 'quantidade', r: 'Quanto gasta para fazer 1', t: 'num', v: r.quantidade, positivo: true, ajuda: 'Exemplo: 0,3 para usar 300 g de um item contado em kg.' }],
    previa: v => { const it = calc.porNome.get(norm(v.item)); return it && v.quantidade > 0 ? h`<div class="caixa"><p>Para fazer 10, gasta <b>${num(R.arred(v.quantidade * 10))} ${it.unidade}</b> de ${it.nome}.</p></div>` : null; },
    async salvar(v) {
      if (g.receitas.some(x => x.id !== id && norm(x.produto) === norm(p) && norm(x.item) === norm(v.item))) return 'Este item já está na receita. Toque nele para mudar a quantidade.';
      await mudar(n => guardar(n, 'receitas', id, { ...v, produto: p }), 'Receita salva.');
    },
    apagar: id && (() => apagar('receitas', id, `${r.item} da receita`)),
  });
}
function telaCalculadora(el) {
  const comReceita = produtos().filter(p => g.receitas.some(r => norm(r.produto) === norm(p)));
  if (!comReceita.length) return por(el, h`${vazio('Para usar a calculadora, crie primeiro a receita de um produto.')}<a class="bt" href="#/receitas">Criar receita</a>`);
  por(el, h`<div class="card"><div class="fx"></div></div>`);
  formulario(el.querySelector('.fx'), {
    campos: [{ n: 'produto', r: 'Produto', t: 'lista', op: comReceita, v: comReceita.length === 1 ? comReceita[0] : '' }, { n: 'unidades', r: 'Quantos quer fazer', t: 'num', positivo: true }],
    botao: false,
    previa(v) {
      if (!v.produto) return null;
      const n = v.unidades > 0 ? v.unidades : 0, r = R.calculadora(g, calc, v.produto, n);
      return h`${n ? h`<div class="alerta ${r.cobre ? 'bom' : 'ruim'}"><b>${r.cobre ? 'Dá para fazer! Tem material para tudo.' : 'Ainda falta material.'}</b></div><div class="caixa">${r.linhas.map(l => h`<div class="linha"><div><b>${l.item}</b><br><span class="mut">precisa ${num(l.precisa)} · tem ${num(l.saldo)} ${l.unidade}</span></div><div class="dir">${l.falta ? h`<span class="st r">Falta ${num(l.falta)} ${l.unidade}</span>` : h`<span class="st g">Tem</span>`}</div></div>`)}</div>` : ''}
        <div class="caixa"><p>Com o que tem hoje, dá para fazer até <b>${num(r.maximo)}</b>.</p></div>`;
    },
    async salvar() { return undefined; },
  });
}
function telaLotes(el) {
  const ord = ['VENCIDO', 'Vence em breve', 'No prazo', '', 'Sem saldo no lote'];
  const com = calc.lotes.filter(l => l.restante > 0).sort((a, b) => ord.indexOf(a.situacao) - ord.indexOf(b.situacao) || (a.vence || '9').localeCompare(b.vence || '9')), sem = porData(calc.lotes.filter(l => l.restante <= 0));
  const lote = l => h`<div class="card"><button class="item" data-a="editLote" data-x="${l.id}"><div class="linha"><div><h3>${l.produto}</h3><span class="mut">Lote ${l.lote || 'sem número'} · feito em ${br(l.data)}</span></div><div class="dir">${etq(l.restante > 0 ? l.situacao : 'Sem saldo no lote')}</div></div>
    <p class="mut">Restam <b>${qtd(l.restante, l.produto)}</b> de ${num(l.liquida)}${l.vence ? ` · validade ${br(l.vence)}${l.restante > 0 ? ` (${textoVence(l.dias).toLowerCase()})` : ''}` : ' · sem validade'}</p></button>
    ${l.situacao === 'VENCIDO' ? h`<button class="bt sec peq" data-a="perda" data-x="${l.id}">Tirar do estoque (venceu)</button>` : ''}</div>`;
  por(el, h`${com.length ? com.map(lote) : vazio('Nenhum lote com saldo.')}${sem.length ? h`<details><summary>Lotes que já acabaram (${sem.length})</summary>${sem.slice(0, 100).map(lote)}</details>` : ''}<p class="nota">O app considera que o lote mais antigo sai primeiro. O aviso de validade começa ${plural(g.params.alertaDias, 'dia', 'dias')} antes.</p>`);
}

// ---------- vendas ----------
function telaVendas(el) {
  const v = R.vendasNoPeriodo(g, periodo.ini, periodo.fim), fiado = g.vendas.filter(x => x.pagamento === R.FIADO && !v.lista.includes(x));
  const linha = x => h`<div class="linha"><button class="item" data-a="editVenda" data-x="${x.id}"><h3>${qtd(x.quantidade, x.produto)} · ${x.produto}</h3><span class="mut">${br(x.data)} · ${lite() ? R.canalLite(x.canal) : x.canal}${x.obs ? ` · ${x.obs}` : ''}</span></button>
    <div class="dir"><b>${x.valor === null ? 'Sem preço' : rs(R.totalVenda(x))}</b>${x.pagamento === R.FIADO ? h`<br><button class="bt sec peq" data-a="recebi" data-x="${x.id}">Recebi</button>` : ''}</div></div>`;
  por(el, h`<button class="bt topo2" data-a="venda">Registrar venda</button>${seletorPeriodo()}
    <div class="card"><span class="mut">Vendido no período</span><p class="saldo">${rs(v.total)}</p>${v.canais.filter(c => c.quantidade).map(c => h`<div class="linha"><div>${c.canal}</div><b class="dir">${rs(c.valor)}</b></div>`)}</div>
    ${calc.aReceber ? h`<div class="alerta"><b>A receber: ${rs(calc.aReceber)}</b></div>` : ''}
    <section class="card"><h2>Vendas do período</h2>${v.lista.length ? porData(v.lista).map(linha) : vazio('Nenhuma venda neste período.')}</section>
    ${fiado.length ? h`<section class="card"><h2>A receber de outros períodos</h2>${porData(fiado).map(linha)}</section>` : ''}`);
}
function formVenda(id, ini = {}) {
  if (!produtos().length) { aviso(`Primeiro cadastre um item do tipo «${lite() ? 'Produto' : R.PRODUTO}» na tela Estoque.`); return; }
  const x = id ? g.vendas.find(y => y.id === id) : ini, c = calcSem('vendas', id), L = lite();
  const preco = p => [...g.vendas].reverse().find(y => norm(y.produto) === norm(p) && y.valor !== null)?.valor ?? null;
  const pUnico = x.produto || (produtos().length === 1 ? produtos()[0] : '');
  return janelaForm(id ? 'Corrigir venda' : 'Registrar venda', {
    campos: [{ n: 'produto', r: 'Produto', t: 'lista', op: [...new Set([...produtos(), ...(x.produto ? [x.produto] : [])])], v: pUnico }, { n: 'quantidade', r: 'Quantidade', t: 'num', v: x.quantidade, positivo: true },
      { n: 'valor', r: 'Preço de cada um (R$)', t: 'num', v: x.valor ?? (id ? null : preco(pUnico)), vazio: true },
      { n: 'canal', r: 'Onde vendeu', t: 'lista', op: L ? R.CANAIS_LITE.map(y => y[0]) : g.listas.canais, v: x.canal ? (L ? R.canalLite(x.canal) : x.canal) : '' },
      L ? { n: 'pagou', r: 'Já pagou?', t: 'botoes', op: ['Sim', 'Não'], v: x.pagamento === undefined ? '' : x.pagamento === R.FIADO ? 'Não' : 'Sim' }
        : { n: 'pagamento', r: 'Como pagou', t: 'botoes', op: g.listas.pagamentos, v: x.pagamento, vazio: !!id && !x.pagamento },
      { n: 'data', r: 'Data', t: 'data', v: x.data || R.hojeISO() }, { n: 'obs', r: 'Cliente ou observação', v: x.obs, vazio: true }],
    aoMudar(n, v, definir) { if (n === 'produto' && !id) definir('valor', preco(v.produto)); },
    previa(v) {
      const it = c.porNome.get(norm(v.produto));
      return h`${v.quantidade > 0 && v.valor > 0 ? h`<div class="caixa"><p>Total: <b>${rs(R.arred(v.quantidade * v.valor))}</b></p></div>` : ''}${v.canal && consignado(v.canal) ? h`<div class="alerta">Venda na Loja Cesol só registra o valor: o estoque já baixou quando o produto foi enviado em consignação.</div>`
        : it ? h`<div class="caixa"><p>No estoque: <b>${num(it.saldo)} ${it.unidade}</b>${v.quantidade > 0 ? h` → <b>${num(R.arred(it.saldo - v.quantidade))}</b>` : ''}</p></div>` : ''}`;
    },
    async salvar({ pagou, ...v }) {
      if (L) {
        // Mantém o canal e a forma de pagamento detalhados, se a venda já tinha.
        v.canal = x.canal && R.canalLite(x.canal) === v.canal ? x.canal : R.CANAIS_LITE.find(y => y[0] === v.canal)[1];
        v.pagamento = pagou === 'Não' ? R.FIADO : x.pagamento === R.FIADO ? '' : x.pagamento || '';
      }
      if (norm(v.canal) !== norm(g.listas.canais[1]) && !await passaDoSaldo(c, v.produto, v.quantidade)) return false;
      await mudar(n => guardar(n, 'vendas', id, { ...v, ...(L ? { lite: true } : {}) }), id ? 'Venda corrigida.' : 'Venda salva.');
    },
    apagar: id && (() => apagar('vendas', id, 'esta venda')),
  });
}
async function recebi(id) {
  if (lite()) {
    if (await perguntar('Recebeu este valor?', 'A venda vai ficar como paga.', 'Sim, recebi')) tentar(mudar(n => guardar(n, 'vendas', id, { pagamento: '', lite: true }), 'Marcada como paga.'));
  } else janelaForm('Como recebeu?', { campos: [{ n: 'pagamento', r: 'Forma de pagamento', t: 'botoes', op: g.listas.pagamentos.filter(p => p !== R.FIADO) }], salvar: v => mudar(n => guardar(n, 'vendas', id, v), 'Marcada como paga.') });
}

// ---------- pedidos ----------
function telaPedidos(el) {
  const ord = ['ATRASADO', 'Entrega próxima', 'Em andamento', 'Falta receber'], abertos = calc.pedidos.filter(p => p.situacao !== 'Concluído').sort((a, b) => ord.indexOf(a.situacao) - ord.indexOf(b.situacao) || (a.entrega || '9').localeCompare(b.entrega || '9'));
  const fim = porData(calc.pedidos.filter(p => p.situacao === 'Concluído'));
  const ped = p => h`<div class="card"><button class="item" data-a="editPedido" data-x="${p.id}"><div class="linha"><div><h3>${p.cliente}</h3><span class="mut">Pedido ${p.numero} · ${br(p.data)}</span></div><div class="dir">${etq(p.situacao)}</div></div>
    <p><b>${qtd(p.quantidade, p.produto)}</b> de ${p.produto}${p.total === null ? '' : ` · ${rs(p.total)}`}<br><span class="mut">${p.entrega ? `Entrega: ${br(p.entrega)}` : 'Sem data de entrega'} · Pago: ${p.pago}</span></p>
    ${p.cobre ? h`<p>${p.cobre === 'Sim' ? h`<span class="st g">Tem no estoque</span>` : h`<span class="st y">Produzir</span> <span class="mut">tem ${num(p.estoque)} no estoque</span>`}</p>` : ''}</button>
    ${p.situacao === 'Concluído' ? '' : h`<div class="dois">${p.entregue === 'Sim' ? '' : h`<button class="bt verde peq" data-a="entreguei" data-x="${p.id}">Entreguei</button>`}${p.pago === 'Sim' ? '' : h`<button class="bt linhav peq" data-a="pedidoPago" data-x="${p.id}">Recebi tudo</button>`}</div>`}</div>`;
  por(el, h`<button class="bt topo2" data-a="pedido">Novo pedido</button>${abertos.length ? abertos.map(ped) : vazio('Nenhum pedido em aberto.')}${fim.length ? h`<details><summary>Pedidos concluídos (${fim.length})</summary>${fim.slice(0, 100).map(ped)}</details>` : ''}`);
}
function formPedido(id) {
  if (!produtos().length) { aviso(`Primeiro cadastre um item do tipo «${lite() ? 'Produto' : R.PRODUTO}» na tela Estoque.`); return; }
  const p = id ? g.pedidos.find(x => x.id === id) : { pago: 'Não', entregue: 'Não', data: R.hojeISO() };
  janelaForm(id ? `Pedido ${p.numero}` : 'Novo pedido', {
    campos: [{ n: 'cliente', r: 'Cliente', v: p.cliente }, { n: 'produto', r: 'Produto', t: 'lista', op: [...new Set([...produtos(), ...(p.produto ? [p.produto] : [])])], v: p.produto || (produtos().length === 1 ? produtos()[0] : '') },
      { n: 'quantidade', r: 'Quantidade', t: 'num', v: p.quantidade, positivo: true }, { n: 'valor', r: 'Preço de cada um (R$)', t: 'num', v: p.valor, vazio: true },
      { n: 'entrega', r: 'Entregar até', t: 'data', v: p.entrega, vazio: true }, { n: 'pago', r: 'Já pagou?', t: 'botoes', op: ['Não', 'Parcial', 'Sim'], v: p.pago },
      ...(id ? [{ n: 'entregue', r: 'Já entregou?', t: 'botoes', op: ['Não', 'Sim'], v: p.entregue }] : []), { n: 'data', r: 'Data do pedido', t: 'data', v: p.data, mais: true }],
    previa(v) {
      const it = calc.porNome.get(norm(v.produto));
      return v.quantidade > 0 && it ? h`<div class="caixa">${v.valor > 0 ? h`<p>Total: <b>${rs(R.arred(v.quantidade * v.valor))}</b></p>` : ''}<p>No estoque: ${num(it.saldo)} ${it.unidade}. ${it.saldo >= v.quantidade ? 'Dá para atender.' : `Faltam ${num(R.arred(v.quantidade - it.saldo))}: precisa produzir.`}</p></div>` : null;
    },
    async salvar(v) {
      if (v.entrega && v.entrega < v.data) return 'A entrega não pode ser antes da data do pedido.';
      await mudar(n => guardar(n, 'pedidos', id, id ? v : { numero: String(Math.max(0, ...n.pedidos.map(x => parseInt(x.numero, 10) || 0)) + 1), entregue: 'Não', ...v }), 'Pedido salvo.');
    },
    apagar: id && (() => apagar('pedidos', id, `o pedido ${p.numero}`)),
  });
}
async function entreguei(id) {
  const p = g.pedidos.find(x => x.id === id);
  if (!await perguntar('Entregou este pedido?', `${num(p.quantidade)} de ${p.produto} para ${p.cliente}.`, 'Sim, entreguei')) return;
  await tentar(mudar(n => guardar(n, 'pedidos', id, { entregue: 'Sim' })));
  // Na planilha, o pedido não baixa estoque: quem baixa é a venda.
  if (await perguntar('Registrar a venda agora?', 'O estoque só baixa quando a venda é registrada. Se você já registrou esta venda, toque em «Já registrei».', 'Registrar venda', 'Já registrei'))
    formVenda(null, { produto: p.produto, quantidade: p.quantidade, valor: p.valor, obs: `${p.cliente} (pedido ${p.numero})`, ...(p.pago === 'Sim' ? {} : { pagamento: R.FIADO }) });
}

// ---------- dados ----------
function telaDados(el) {
  por(el, h`<section class="card"><h2>Guardar uma cópia</h2><p class="mut">${g.backupEm ? `Último backup: ${br(R.isoDe(new Date(g.backupEm)))}.` : 'Você ainda não fez backup.'} Mande para o WhatsApp de alguém de confiança.</p>
      <div class="bots"><button class="bt" data-a="backup">${ic('exportar')}Fazer backup</button><button class="bt sec" data-a="restaurar">${ic('importar')}Restaurar um backup</button></div></section>
    <section class="card"><h2>Planilha e relatórios</h2>${seletorPeriodo()}<div class="bots">
      <button class="bt sec esq" data-a="excel">${ic('exportar')}Planilha Excel, com tudo</button><button class="bt sec esq" data-a="pdf">${ic('exportar')}Relatório em PDF, do período</button>
      <button class="bt sec esq" data-a="csv">${ic('exportar')}Vendas por canal (CSV), do período</button><a class="bt sec esq" href="#/importar">${ic('importar')}Importar planilha</a></div></section>
    <section class="card"><h2>App</h2><div class="bots"><button class="bt sec esq" data-a="trocarModo">${ic('painel')}Mudar para o modo ${lite() ? 'Completo' : 'Lite'}</button>
      <a class="bt sec esq" href="#/ajustes">${ic('ajustes')}Ajustes</a><button class="bt sec esq" data-a="sair">${ic('sair')}Sair</button></div></section>`);
}
const nomeArq = (t, ext) => `${t} ${g.nome.replace(/[\\/:*?"<>|]/g, ' ').trim()} ${R.hojeISO()}.${ext}`;
async function gerar(fn, nome) {
  aviso('Preparando o arquivo…');
  try { const b = await fn(); $('aviso').classList.remove('ver'); return await arquivoPronto(b, nome); } catch (e) {
    console.error(e); aviso(e instanceof ErroPlanilha ? e.message : 'Não consegui criar o arquivo. Tente de novo.'); return false;
  }
}
async function backup() {
  // .txt porque o WhatsApp e o celular aceitam compartilhar este tipo de arquivo.
  const agora = new Date().toISOString();
  if (await gerar(async () => new Blob([gerarBackup(g, agora)], { type: 'text/plain' }), nomeArq('Backup', 'txt'))) await tentar(mudar(n => { n.backupEm = agora; }, 'Backup feito.'));
}
function escolherArquivo(aceita) {
  return new Promise(ok => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = aceita; i.hidden = true; i.id = 'arquivo';
    $('arquivo')?.remove(); document.body.append(i);
    i.onchange = () => { ok(i.files[0]); i.remove(); };
    i.click();
  });
}
const contagem = x => [[x.itens.length, 'item', 'itens'], [x.movimentos.length, 'entrada ou saída', 'entradas e saídas'], [x.producao.length, 'lote', 'lotes'], [x.vendas.length, 'venda', 'vendas'], [x.pedidos.length, 'pedido', 'pedidos']].filter(c => c[0]).map(c => plural(...c)).join(', ') || 'nenhum registro';
async function abrirBackup() {
  const arq = await escolherArquivo('.txt,.json,text/plain,application/json');
  try { return lerBackup(await arq.text()); } catch (e) { await perguntar('Não deu certo', e.message, 'Entendi', 'Fechar'); return null; }
}
async function restaurar() {
  const b = await abrirBackup();
  if (!b || !await perguntar('Trocar tudo pelo backup?', `Backup de «${b.grupo.nome}», feito em ${br(R.isoDe(new Date(b.geradoEm)))}: ${contagem(b.grupo)}. O que está no aparelho agora (${contagem(g)}) será apagado.`, 'Trocar pelo backup', 'Cancelar', true)) return;
  await tentar(mudar(n => { const { id, senha } = n; Object.keys(n).forEach(k => delete n[k]); Object.assign(n, b.grupo, { id, senha }); }, 'Backup restaurado.'));
  grupos = await B.listarGrupos(); ir('painel');
}
async function restaurarNovo() {
  const b = await abrirBackup();
  if (!b) return;
  janelaForm('Restaurar backup', {
    campos: camposSenha, botao: 'Restaurar',
    async salvar(v) {
      if (grupos.some(x => norm(x.nome) === norm(b.grupo.nome))) return 'Este empreendimento já está no aparelho. Entre nele e use «Restaurar um backup» na tela Dados.';
      const ruim = senhaRuim(v);
      if (ruim) return ruim;
      const x = { ...b.grupo, senha: await B.criarSenha(v.senha) };
      await B.salvarGrupo(x); grupos = await B.listarGrupos(); entrar(x);
    },
  }, h`<p><b>${b.grupo.nome}</b>: ${contagem(b.grupo)}.</p>`);
}
async function trocarModo() {
  if (!lite()) {
    if (await perguntar('Mudar para o Lite?', 'As telas ficam mais simples: somem Produção, Lotes e Calculadora. Nada é apagado e os saldos não mudam. Você pode voltar quando quiser.', 'Mudar para o Lite')) { await tentar(mudar(n => { n.modo = 'lite'; delete n.novo; }, 'Agora você está no modo Lite.')); ir('painel'); }
    return;
  }
  const pagas = g.vendas.filter(v => v.lite && v.pagamento !== R.FIADO && !v.pagamento).length;
  janelaForm('Mudar para o Completo', {
    campos: pagas ? [{ n: 'pagamento', r: pagas === 1 ? 'Como foi paga a venda que já está no app?' : `Como foram pagas as ${pagas} vendas que já estão no app?`, t: 'botoes', op: [...g.listas.pagamentos.filter(p => p !== R.FIADO), ['-', 'Deixar em branco']] }] : [],
    botao: 'Mudar para o Completo',
    async salvar(v) { await mudar(n => R.migrarParaCompleto(n, v.pagamento === '-' ? '' : v.pagamento || ''), 'Agora você está no modo Completo.'); ir('painel'); },
  }, h`<p>Aparecem as telas de Produção, Receitas, Lotes e Calculadora. Os saldos continuam iguais.</p><div class="alerta"><p><b>Muda na Loja Cesol:</b></p><p>Quando mandar produto em consignação, registre em «Saiu», com o motivo Consignação. Depois, a venda no canal «${g.listas.canais[1]}» só registra o valor e não baixa o estoque de novo.</p></div>`);
}

function telaImportar(el) {
  const L = leitura, tem = g.itens.length || g.movimentos.length || g.vendas.length || g.pedidos.length;
  if (!L) return por(el, h`<div class="card"><p>Escolha a planilha do CEPSol (arquivo .xlsx), Lite ou Completa. O app confere tudo antes de mudar qualquer coisa.</p><button class="bt" data-a="lerPlanilha">${ic('importar')}Escolher planilha</button></div>`);
  if (L.falha) return por(el, h`<div class="alerta ruim" role="alert"><p><b>Nada foi importado.</b></p><p>${L.falha}</p></div><button class="bt" data-a="lerPlanilha">Escolher outra planilha</button>`);
  const d = L.dados;
  if (L.erros.length) return por(el, h`<div class="alerta ruim" role="alert"><p><b>Nada foi importado.</b></p><p>${plural(L.erros.length, 'problema encontrado', 'problemas encontrados')}. Corrija na planilha, salve e tente de novo.</p></div>
    <div class="card">${L.erros.slice(0, 50).map(e => h`<div class="linha"><div><b>Aba ${e.aba}${e.linha ? `, linha ${e.linha}` : ''}</b><br>${e.msg}</div></div>`)}${L.erros.length > 50 ? vazio(`E mais ${L.erros.length - 50}.`) : ''}</div><button class="bt" data-a="lerPlanilha">Escolher de novo</button>`);
  const cont = [['Itens', d.itens], ...(L.modelo === 'completo' ? [['Linhas de receita', d.receitas]] : []), ['Entradas e saídas', d.movimentos], ...(L.modelo === 'completo' ? [['Lotes produzidos', d.producao]] : []), ['Vendas', d.vendas], ['Pedidos', d.pedidos]];
  const novos = tem ? R.acrescentarNovos(g, d, L.modelo === 'lite') : d;
  por(el, h`<div class="card"><h2>${L.nome || 'Planilha sem nome'}</h2><p class="mut">Modelo ${L.modelo === 'lite' ? 'Lite' : 'Completo'} · ${L.arquivo}</p>${cont.map(([n, l]) => h`<div class="linha"><div>${n}</div><b class="dir">${l.length}</b></div>`)}</div>
    <div class="alerta bom"><b>Conferido: nomes, datas e números estão certos.</b></div>${L.avisos.map(a => h`<div class="alerta">${a}</div>`)}
    ${L.exemplo ? h`<div class="alerta"><p><b>Parece a planilha de exemplo.</b></p><p>Ela tem dados inventados («Mel 300 g», «Casa de Mel Vale da Serra»). Importe só se for para testar.</p></div>` : ''}
    <div class="card"><div class="fx"></div></div>`);
  formulario(el.querySelector('.fx'), {
    campos: tem ? [{ n: 'como', r: 'Como importar', t: 'botoes', op: [['acrescentar', 'Acrescentar só o que é novo'], ['substituir', 'Substituir tudo']] }] : [], botao: 'Importar',
    previa: v => (v.como === 'acrescentar' ? h`<div class="caixa"><p>Vão entrar: <b>${contagem(novos)}</b>. O que já está no app fica como está.</p></div>` : v.como === 'substituir' ? h`<div class="alerta ruim">Tudo o que está no app agora (${contagem(g)}) será apagado.</div>` : null),
    async salvar(v) {
      const troca = !tem || v.como === 'substituir';
      if (tem && troca && !await perguntar('Substituir tudo?', 'Os dados que estão no app serão apagados e não dá para desfazer. Se tiver dúvida, faça um backup antes.', 'Substituir tudo', 'Cancelar', true)) return false;
      await mudar(n => importarPara(n, L, troca), 'Planilha importada.');
      grupos = await B.listarGrupos(); leitura = null; ir('painel');
    },
  });
}
export function importarPara(n, L, troca) {
  delete n.novo;
  const d = JSON.parse(JSON.stringify(L.dados));
  if (troca) {
    n.modo = L.modelo; Object.assign(n, d);
    if (L.nome && !grupos.some(x => x.id !== n.id && norm(x.nome) === norm(L.nome))) n.nome = L.nome;
    if (L.listas) n.listas = L.listas;
    if (L.params) n.params = L.params;
    return;
  }
  const novos = R.acrescentarNovos(n, d, L.modelo === 'lite');
  // Lançamentos do Lite entrando em quem usa o Completo ganham os nomes completos.
  if (L.modelo === 'lite' && n.modo === 'completo') R.migrarParaCompleto(novos);
  delete novos.modo;
  if (L.listas) for (const [k, l] of Object.entries(L.listas)) for (const x of l) if (!n.listas[k].some(y => norm(y) === norm(x))) n.listas[k].push(x);
  const nomes = new Map([...novos.itens, ...n.itens].map(i => [norm(i.nome), i.nome]));
  for (const [t, l] of Object.entries(novos)) {
    if (t !== 'itens') for (const x of l) for (const c of ['item', 'produto']) if (x[c] !== undefined) x[c] = nomes.get(norm(x[c])) ?? x[c];
    n[t].push(...l);
  }
  n.producao.sort((a, b) => a.data.localeCompare(b.data));
}
async function abrirPlanilha() {
  const arq = await escolherArquivo('.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  if (!arq) return;
  aviso('Conferindo a planilha…');
  try { leitura = { ...await lerPlanilha(await arq.arrayBuffer()), arquivo: arq.name }; } catch (e) {
    if (!(e instanceof ErroPlanilha)) console.error(e);
    leitura = { falha: e instanceof ErroPlanilha ? e.message : 'Não consegui ler este arquivo. Tente de novo.' };
  }
  $('aviso').classList.remove('ver'); atualizar(); scrollTo(0, 0);
}

function telaAjustes(el) {
  const LS = [['canais', 'Canais de venda'], ['motivos', 'Motivos de entrada e saída'], ['pagamentos', 'Formas de pagamento'], ['unidades', 'Unidades de medida'], ['categorias', 'Categorias']].slice(0, lite() ? 0 : 5);
  if (lite()) LS.push(['unidades', 'Unidades de medida']);
  por(el, h`<div class="card"><div class="fx"></div></div>${LS.map(([k, t]) => h`<details class="card"><summary>${t}</summary>${g.listas[k].map(x => h`<div class="linha"><div>${x}</div></div>`)}<button class="bt sec peq" data-a="novaLista" data-x="${k}">Colocar mais um</button></details>`)}
    <div class="bots"><button class="bt sec" data-a="trocarSenha">Trocar a senha</button><button class="bt sec" data-a="apagarGrupo" data-x="${g.id}">Apagar este empreendimento do aparelho</button></div>`);
  formulario(el.querySelector('.fx'), {
    campos: [{ n: 'nome', r: 'Nome do empreendimento', v: g.nome, max: 80 },
      ...(lite() ? [] : [{ n: 'margem', r: 'Avisar «atenção» quando faltar pouco (%)', t: 'num', v: R.arred(g.params.margem * 100), ajuda: 'Com 50%, um item de mínimo 10 fica em atenção até 15.' }, { n: 'alertaDias', r: 'Avisar da validade quantos dias antes', t: 'num', v: g.params.alertaDias }]),
      { n: 'lembrar', r: 'Lembrar do backup toda semana', t: 'botoes', op: ['Sim', 'Não'], v: g.lembrarBackup ? 'Sim' : 'Não' }],
    async salvar(v) {
      if (grupos.some(x => x.id !== g.id && norm(x.nome) === norm(v.nome))) return 'Já existe um empreendimento com este nome neste aparelho.';
      await mudar(n => { n.nome = v.nome; n.lembrarBackup = v.lembrar === 'Sim'; if (!lite()) n.params = { margem: v.margem / 100, alertaDias: Math.round(v.alertaDias) }; }, 'Ajustes salvos.');
      grupos = await B.listarGrupos();
    },
  });
}
function novaLista(k) {
  janelaForm('Colocar na lista', { campos: [{ n: 'nome', r: 'Nome', max: 60 }],
    async salvar(v) {
      if (g.listas[k].some(x => norm(x) === norm(v.nome))) return 'Já está na lista.';
      if (g.listas[k].length >= 30) return 'A lista já está cheia (30 nomes).';
      await mudar(n => { n.listas[k].push(v.nome); }, 'Salvo.');
    } });
}
async function apagarGrupo(id) {
  const x = grupos.find(y => y.id === id);
  janelaForm('Apagar do aparelho', {
    campos: [{ n: 'nome', r: 'Para confirmar, escreva o nome do empreendimento' }], botao: 'Apagar tudo',
    async salvar(v) {
      if (norm(v.nome) !== norm(x.nome)) return 'O nome está diferente.';
      await B.apagarGrupo(id); grupos = await B.listarGrupos(); g = null; location.hash = ''; telaEntrada(); aviso('Apagado do aparelho.');
    },
  }, h`<div class="alerta ruim">Tudo de «${x.nome}» neste aparelho será apagado: ${contagem(x)}. Não dá para desfazer. Só um arquivo de backup traz os dados de volta.</div>`);
}

// ---------- toques ----------
const fecharJanela = el => el.closest('dialog')?.close();
const ACOES = {
  criar: telaCriar, entrada: telaEntrada, restaurarNovo,
  esqueci() {
    janela('Esqueci a senha', h`<p>A senha fica só neste aparelho e ninguém consegue ver qual é, nem o Cesol.</p><p>Se você tem um arquivo de backup, apague o empreendimento do aparelho e depois toque em «Já tenho um arquivo de backup». Você vai criar uma senha nova.</p>
      <div class="bots">${grupos.map(x => h`<button class="bt sec" data-a="apagarGrupo" data-x="${x.id}">Apagar ${x.nome}</button>`)}</div>`);
  },
  async modoInicial(x) { await tentar(mudar(n => { n.modo = x; delete n.novo; })); ir('estoque'); },
  importarInicial() { location.hash = '#/importar'; },
  depois() { lembreteFechado = true; atualizar(); },
  filtro(x) { const p = document.querySelector('.chips').scrollLeft; filtro = x; atualizar(); document.querySelector('.chips').scrollLeft = p; document.querySelector('.chips [aria-pressed=true]').focus({ preventScroll: true }); },
  item: verItem, novoItem: () => formItem(), editItem(x, el) { fecharJanela(el); formItem(x); },
  mov(x, el) { fecharJanela(el); formMov(el.dataset.t, g.itens.find(i => i.id === x)?.nome); },
  editMov(x) { formMov(g.movimentos.find(m => m.id === x).tipo, null, x); },
  histItem(x, el) { filtroHist = g.itens.find(i => i.id === x).nome; fecharJanela(el); ir('historico'); },
  editLote(x) { janelaForm('Corrigir lote', defLote(x)); },
  perda(x) { const l = calc.lotes.find(y => y.id === x); formMov('Saída', l.produto, null, { quantidade: l.restante, motivo: g.listas.motivos.find(m => norm(m) === 'perda/vencimento'), obs: `Lote ${l.lote} venceu` }); },
  novaRec: x => formRec(x), editRec: x => formRec(null, x),
  venda: () => formVenda(), editVenda: formVenda, recebi, pedido: () => formPedido(), editPedido: formPedido, entreguei,
  pedidoPago: async x => { if (await perguntar('Recebeu tudo deste pedido?', 'O pedido vai ficar como pago.', 'Sim, recebi')) tentar(mudar(n => guardar(n, 'pedidos', x, { pago: 'Sim' }), 'Pedido pago.')); },
  mes(x) { periodo = R.mesDe(periodo.ini, +x); atualizar(); },
  datas() {
    janelaForm('Escolher o período', { campos: [{ n: 'ini', r: 'De', t: 'data', v: periodo.ini }, { n: 'fim', r: 'Até', t: 'data', v: periodo.fim }], botao: 'Mostrar',
      async salvar(v) { if (v.fim < v.ini) return 'A data final vem antes da inicial.'; periodo = v; atualizar(); } });
  },
  backup, restaurar, trocarModo, novaLista, apagarGrupo, lerPlanilha: abrirPlanilha,
  excel: () => gerar(async () => exportarPlanilha(g, calc, periodo, await (await fetch(lite() ? 'modelos/lite.xlsx' : 'modelos/completo.xlsx')).arrayBuffer()), nomeArq(lite() ? 'CEPSol Lite' : 'CEPSol', 'xlsx')),
  pdf: () => gerar(async () => relatorioPdf(g, calc, periodo), nomeArq('Relatório', 'pdf')),
  csv: () => gerar(async () => csvCanais(g, periodo), nomeArq('Vendas por canal', 'csv')),
  trocarSenha() {
    janelaForm('Trocar a senha', { campos: [{ n: 'atual', r: 'Senha de agora', t: 'senha', auto: 'current-password' }, ...camposSenha],
      async salvar(v) {
        if (!await B.conferirSenha(v.atual, g.senha)) return 'A senha de agora não está certa.';
        const ruim = senhaRuim(v);
        if (ruim) return ruim;
        const senha = await B.criarSenha(v.senha);
        await mudar(n => { n.senha = senha; }, 'Senha trocada.'); grupos = await B.listarGrupos();
      } });
  },
  async sair() { grupos = await B.listarGrupos(); g = null; location.hash = ''; telaEntrada(); },
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-a]');
  if (b) ACOES[b.dataset.a](b.dataset.x, b);
});

// ---------- início ----------
try {
  grupos = await B.listarGrupos();
  telaEntrada();
} catch (e) {
  console.error(e);
  topoSimples('CEPSol', 'Produção e estoque');
  por($('tela'), h`<div class="alerta ruim"><p><b>O app não conseguiu guardar dados neste navegador.</b></p><p>Feche a navegação anônima ou abra no Chrome (Android) ou no Safari (iPhone).</p></div>`);
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(e => console.warn('Sem modo offline:', e.message));
