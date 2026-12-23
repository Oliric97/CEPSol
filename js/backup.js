// Backup: um arquivo com tudo do empreendimento, sem a senha.
import { novoGrupo, novoId, dataValida, listasPadrao } from './regras.js';

export function gerarBackup(g, agora = new Date().toISOString()) {
  const { senha, ...grupo } = g;
  return JSON.stringify({ app: 'CEPSol', versao: 1, geradoEm: agora, grupo });
}

const T = v => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
const N = v => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const NR = v => { const n = N(v); if (n === null) throw new Error('numero'); return n; };
const D = v => { if (!dataValida(v)) throw new Error('data'); return v; };
const OPC = (v, aceitos) => { if (!aceitos.includes(v)) throw new Error('opcao'); return v; };
const lite = x => (x.lite === true ? { lite: true } : {});
const FORMAS = {
  itens: x => ({ categoria: T(x.categoria), nome: T(x.nome), unidade: T(x.unidade), minimo: N(x.minimo), prazo: N(x.prazo), fornecedor: T(x.fornecedor) }),
  receitas: x => ({ produto: T(x.produto), item: T(x.item), quantidade: NR(x.quantidade) }),
  movimentos: x => ({ data: D(x.data), item: T(x.item), tipo: OPC(x.tipo, ['Entrada', 'Saída']), motivo: T(x.motivo), quantidade: NR(x.quantidade), custo: N(x.custo), obs: T(x.obs), ...lite(x) }),
  producao: x => ({ data: D(x.data), lote: T(x.lote), produto: T(x.produto), quantidade: NR(x.quantidade), perdas: N(x.perdas) || 0, quem: T(x.quem), obs: T(x.obs), validade: N(x.validade) }),
  vendas: x => ({ data: D(x.data), canal: T(x.canal), produto: T(x.produto), quantidade: NR(x.quantidade), valor: N(x.valor), pagamento: T(x.pagamento), obs: T(x.obs), ...lite(x) }),
  pedidos: x => ({ numero: T(x.numero), data: D(x.data), cliente: T(x.cliente), produto: T(x.produto), quantidade: NR(x.quantidade), valor: N(x.valor), entrega: x.entrega ? D(x.entrega) : null, pago: OPC(x.pago, ['Sim', 'Parcial', 'Não']), entregue: OPC(x.entregue, ['Sim', 'Não']) }),
};

// Confere cada campo: um arquivo estragado não pode entrar pela metade.
export function lerBackup(texto) {
  let j;
  try { j = JSON.parse(texto.replace(/^\ufeff/, '')); } catch { throw new Error('Este arquivo não é um backup do CEPSol. Escolha o arquivo que começa com "Backup".'); }
  if (!['CEPSol', 'ProdSol'].includes(j?.app) || !j.grupo) throw new Error('Este arquivo não é um backup do CEPSol. Escolha o arquivo que começa com "Backup".');
  if (j.versao !== 1) throw new Error('Este backup foi feito em uma versão mais nova do app. Atualize o app e tente de novo.');
  try {
    const o = j.grupo, g = novoGrupo(T(o.nome).trim() || 'Sem nome', o.modo === 'lite' ? 'lite' : 'completo');
    for (const [nome, forma] of Object.entries(FORMAS)) g[nome] = o[nome].map(x => ({ id: novoId(), ...forma(x) }));
    const padrao = listasPadrao();
    for (const n of Object.keys(padrao)) {
      const l = (o.listas?.[n] || []).filter(x => typeof x === 'string' && x);
      g.listas[n] = l.length ? l : padrao[n];
    }
    g.params = { margem: N(o.params?.margem) ?? 0.5, alertaDias: N(o.params?.alertaDias) ?? 30 };
    g.lembrarBackup = o.lembrarBackup !== false;
    g.criadoEm = T(o.criadoEm) || g.criadoEm;
    g.backupEm = T(j.geradoEm) || null;
    return { grupo: g, geradoEm: T(j.geradoEm) };
  } catch { throw new Error('Este backup está com defeito e não pode ser usado. Tente outro arquivo de backup.'); }
}

// Lembrete semanal: passou uma sexta-feira (ou 7 dias) sem backup.
export function precisaBackup(g, agora = new Date()) {
  if (!g.lembrarBackup || !(g.itens.length || g.movimentos.length || g.vendas.length)) return false;
  const sexta = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - ((agora.getDay() + 2) % 7));
  return new Date(g.backupEm || g.criadoEm) < sexta;
}
