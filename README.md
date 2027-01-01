# Token Phrase

Escreva uma frase, aperte Enter e toque numa palavra: ela muda para um
sinônimo que mantém o sentido da frase. Toque de novo para outro sinônimo.

## Como funciona

- A frase vira palavras tocáveis. Maiúscula inicial e pontuação são preservadas.
- Ao tocar numa palavra, o site chama **ao mesmo tempo** três IAs:
  - **Groq** (`llama-3.1-8b-instant`)
  - **NVIDIA** (`meta/llama-3.1-8b-instruct`, endpoint `integrate.api.nvidia.com`)
  - **Cloudflare Workers AI** (`@cf/meta/llama-3.1-8b-instruct-fast`, pelo binding `AI`)
- Quem responder primeiro com um sinônimo válido vence; provedor sem chave,
  lento (mais de 6 segundos) ou com erro é pulado sem travar a página.
- Se todas as IAs falharem, entra o **banco local** de sinônimos em português
  (`sinonimos.js`, mais de 2.300 palavras), que também alimenta os toques
  seguintes para variar mais.
- A tela mostra, discretamente, de qual fonte veio o último sinônimo.
- Limites de proteção: frase de até 280 caracteres e até 30 pedidos por
  minuto por visitante, para cuidar das cotas grátis.

## Publicar (GitHub → Cloudflare Pages)

1. Crie um repositório no GitHub e envie estes arquivos.
2. Na Cloudflare: **Workers & Pages → Create → Pages → Connect to Git** e
   escolha o repositório.
3. Framework preset: **None** · Build command: **vazio** · Output directory: **`/`**
4. **Save and Deploy**. O endereço fica `https://token-phrase.pages.dev`
   (se o nome do projeto for `token-phrase`).

## As chaves são de quem visita

**O site não guarda nenhuma chave** — nem no código, nem na Cloudflare.
Groq e NVIDIA funcionam com a chave que o próprio visitante digita na área
"Suas chaves de IA" da página:

- A chave fica guardada **só no navegador do visitante** (para não precisar
  digitar toda vez), com botão para apagar quando quiser.
- A cada pedido, a chave vai junto pela conexão segura (HTTPS) e é usada
  **só naquela chamada**: o servidor não grava, não registra em log e não
  devolve a chave na resposta.
- Sem chave digitada, aquele provedor é pulado. Sem nenhuma chave, o site
  funciona com a IA da Cloudflare e o banco local.
- Chave grátis da Groq: <https://console.groq.com/keys>
- Chave grátis da NVIDIA: <https://build.nvidia.com>

Não cole chave nenhuma no painel da Cloudflare nem em arquivo do
repositório. A única configuração no painel é o binding do Workers AI
(IA da Cloudflare, que não usa chave): ele já está declarado no
`wrangler.toml`; se não aparecer no projeto publicado pelo Git, crie em
**Settings → Bindings → Add → Workers AI**, com o nome **`AI`**, e publique
de novo.

Modelos alternativos (opcional, em Variables and Secrets — só nomes de
modelo, nunca chaves): `GROQ_MODEL`, `NVIDIA_MODEL` e `CF_AI_MODEL`.

## Limites honestos

- Workers AI grátis: **10.000 neurons por dia** na conta; acabou, essa IA é
  pulada até o dia seguinte (as outras fontes continuam).
- Groq e NVIDIA têm limites próprios do plano grátis da chave de cada
  visitante; estourar o limite só faz aquele provedor ser pulado.
- Sem nenhuma chave do visitante e sem binding, o site funciona só com o
  banco local.
- Sinônimo de IA pode ocasionalmente não encaixar perfeitamente na frase;
  tocar de novo traz outra opção.

## Arquivos

- `index.html`, `style.css`, `app.js` — a tela
- `logica.js` — separar a frase, preservar pontuação/maiúsculas, ciclar opções
- `sinonimos.js` — banco local de sinônimos
- `functions/api/sinonimo.js` — a corrida entre as três IAs + banco de reserva
- `tools/test_site.mjs` — testes (`node tools/test_site.mjs`)
