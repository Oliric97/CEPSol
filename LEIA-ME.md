# CEPSol: app de produção e estoque (Fase 1)

App que se instala no celular e funciona sem internet. Os dados ficam só no aparelho.

## Abrir neste computador

Clique com o botão direito em `servidor.ps1` e escolha **Executar com o PowerShell**. Depois abra <http://localhost:8123>.
Abrir o `index.html` direto, com dois cliques, não funciona.

Se o Windows bloquear o arquivo, abra o PowerShell nesta pasta e use:

```powershell
powershell -ExecutionPolicy Bypass -File .\servidor.ps1
```

## Colocar nos celulares

A pasta precisa estar em um endereço que comece com `https://` (GitHub Pages, Netlify ou o site do Cesol). É só enviar a pasta como está.
No celular, abra o endereço e escolha **Instalar app** (Android) ou **Compartilhar > Adicionar à Tela de Início** (iPhone).
Os dados ficam ligados ao endereço: se o endereço mudar, faça um backup antes e restaure no novo.

## Testes

Com o servidor aberto, entre em <http://localhost:8123/testes.html>. Os testes cobrem as regras da planilha (seções 6, 13 e 15 do briefing), importar, exportar e backup.

## Ao mudar o app

1. Aumente o número de `VERSAO` em `sw.js`. Sem isso, os celulares continuam com a versão antiga.
2. Se criar um arquivo novo, coloque-o na lista `ARQUIVOS` do `sw.js`.
3. Rode os testes.

| Arquivo | O que faz |
| --- | --- |
| `js/regras.js` | Contas: saldo, situação, lotes, pedidos, calculadora, mudança de modo |
| `js/planilha.js` | Importa e exporta as planilhas Completa e Lite |
| `js/xlsx.js` | Lê e grava arquivos `.xlsx` |
| `js/relatorio.js` | Relatório em PDF |
| `js/backup.js`, `js/banco.js` | Backup, dados no aparelho e senha |
| `js/app.js`, `js/ui.js` | Telas e formulários |
| `modelos/completo.xlsx`, `modelos/lite.xlsx` | Planilhas em branco usadas na exportação |

## Limites

- A senha impede que outra pessoa abra o app, mas os dados no aparelho não são criptografados. O arquivo de backup também pode ser lido por quem o tiver.
- A planilha Completa exportada aceita até 100 itens, 996 vendas, 996 entradas e saídas, 996 lotes e 496 pedidos.
- O modelo Lite tem espaço para 40 itens, 400 entradas e saídas, 500 vendas e 200 pedidos. Acima disso, o app exporta uma planilha Lite mais simples, sem os logos, que também pode ser importada.
- Mudar uma receita muda também a conta das produções antigas, como na planilha.
