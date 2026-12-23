// Dados guardados só neste aparelho (IndexedDB) e senha local.
let abrindo;
function abrir() {
  abrindo ??= new Promise((ok, erro) => {
    const p = indexedDB.open('prodsol', 1);
    p.onupgradeneeded = () => p.result.createObjectStore('grupos', { keyPath: 'id' });
    p.onsuccess = () => ok(p.result);
    p.onerror = () => { abrindo = undefined; erro(p.error); };
  });
  return abrindo;
}
async function fazer(modo, acao) {
  const db = await abrir();
  return new Promise((ok, erro) => {
    const t = db.transaction('grupos', modo), r = acao(t.objectStore('grupos'));
    t.oncomplete = () => ok(r.result);
    t.onerror = t.onabort = () => erro(t.error);
  });
}
export const listarGrupos = () => fazer('readonly', s => s.getAll());
export const salvarGrupo = g => fazer('readwrite', s => s.put(g));
export const apagarGrupo = id => fazer('readwrite', s => s.delete(id));

export function pedirArmazenamentoFixo() {
  navigator.storage?.persist?.().catch(() => {});
}

const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function embaralhar(senha, sal) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(senha), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(sal), iterations: 150000 }, k, 256));
}
// A senha nunca é guardada: só um código que não dá para desfazer.
export async function criarSenha(senha) {
  const sal = hex(crypto.getRandomValues(new Uint8Array(16)));
  return { sal, codigo: await embaralhar(senha, sal) };
}
export const conferirSenha = async (senha, s) => (await embaralhar(senha, s.sal)) === s.codigo;
