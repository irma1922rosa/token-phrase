// POST /api/sinonimo  { frase, palavra, excluir: [...], chaves: { groq, nvidia } }
// Chama Groq, NVIDIA e Workers AI AO MESMO TEMPO; quem responder primeiro
// com sinônimos válidos vence. Provedor sem chave, lento ou com erro é
// pulado. Se todas as IAs falharem, responde com o banco local.
// O site NÃO guarda nenhuma chave: Groq e NVIDIA usam a chave que o
// próprio visitante digitou no navegador e mandou neste pedido (HTTPS).
// Ela é usada só nesta chamada — não é gravada, não entra em log e não
// volta na resposta. Chave no ambiente do projeto é ignorada de propósito.
// Workers AI usa o binding AI da Cloudflare e não precisa de chave.

import { sinonimosDoBanco, normalizar } from "../../sinonimos.js";

const TIMEOUT_MS = 12000;
const MAX_FRASE = 280;
const MAX_PALAVRA = 40;

// Limite simples por IP para proteger as cotas grátis (memória do isolate).
const acessos = new Map();
function limitado(ip) {
  const agora = Date.now();
  const janela = (acessos.get(ip) || []).filter((t) => agora - t < 60000);
  janela.push(agora);
  acessos.set(ip, janela);
  if (acessos.size > 5000) acessos.clear();
  return janela.length > 30; // 30 pedidos por minuto por IP
}

function prompt(frase, palavra, excluir) {
  const fora = excluir.length ? ` Não use: ${excluir.join(", ")}.` : "";
  return [
    {
      role: "system",
      content:
        "Você troca uma palavra de uma frase em português por sinônimos que mantêm o sentido da frase, " +
        "respeitando gênero, número e tempo verbal. Responda apenas com até 5 sinônimos, um por linha, " +
        "sem numeração, sem aspas e sem explicação.",
    },
    {
      role: "user",
      content: `Frase: "${frase}"\nPalavra para trocar: "${palavra}"${fora}\nSinônimos:`,
    },
  ];
}

// Valida a resposta da IA: só palavras/expressões curtas, diferentes da
// original e fora da lista de excluídas. Explicação longa é descartada.
export function limparResposta(texto, palavra, excluir = []) {
  const fora = new Set(excluir.map(normalizar));
  fora.add(normalizar(palavra));
  const vistos = new Set();
  const saida = [];
  for (const linhaBruta of String(texto || "").split(/\n|;/)) {
    const linha = linhaBruta
      .replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "")
      .replace(/^["'“”]+|["'“”.,!]+$/g, "")
      .trim()
      .toLowerCase();
    if (!linha || linha.length > 30) continue;
    if (!/^[\p{L}][\p{L}'’-]*( [\p{L}][\p{L}'-]*){0,2}$/u.test(linha)) continue;
    const chave = normalizar(linha);
    if (fora.has(chave) || vistos.has(chave)) continue;
    vistos.add(chave);
    saida.push(linha);
    if (saida.length >= 5) break;
  }
  return saida;
}

async function chamarChatCompletions(url, chave, modelo, mensagens, sinal) {
  const resp = await fetch(url, {
    method: "POST",
    signal: sinal,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${chave}` },
    body: JSON.stringify({ model: modelo, messages: mensagens, temperature: 0.7, max_tokens: 60 }),
  });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const dados = await resp.json();
  return dados?.choices?.[0]?.message?.content || "";
}

function comTimeout(fabrica, controladores) {
  const controlador = new AbortController();
  controladores.push(controlador);
  const relogio = setTimeout(() => controlador.abort(), TIMEOUT_MS);
  return fabrica(controlador.signal).finally(() => clearTimeout(relogio));
}

// Monta os provedores disponíveis: chaves do visitante (do pedido) +
// Workers AI pelo binding. Sem chave/binding, o provedor é pulado.
export function provedores(env, chaves, frase, palavra, excluir) {
  const mensagens = prompt(frase, palavra, excluir);
  const lista = [];
  if (chaves?.groq) {
    lista.push({
      nome: "groq",
      chamar: (sinal) =>
        chamarChatCompletions(
          "https://api.groq.com/openai/v1/chat/completions",
          chaves.groq,
          env.GROQ_MODEL || "llama-3.1-8b-instant",
          mensagens,
          sinal
        ),
    });
  }
  if (chaves?.nvidia) {
    lista.push({
      nome: "nvidia",
      chamar: (sinal) =>
        chamarChatCompletions(
          "https://integrate.api.nvidia.com/v1/chat/completions",
          chaves.nvidia,
          env.NVIDIA_MODEL || "meta/llama-3.1-8b-instruct",
          mensagens,
          sinal
        ),
    });
  }
  if (env.AI && typeof env.AI.run === "function") {
    lista.push({
      nome: "cloudflare",
      chamar: async () => {
        const r = await env.AI.run(env.CF_AI_MODEL || "@cf/meta/llama-3.1-8b-instruct-fast", {
          messages: mensagens,
          temperature: 0.7,
          max_tokens: 60,
        });
        return r?.response || r?.result?.response || r?.choices?.[0]?.message?.content || "";
      },
    });
  }
  return lista;
}

// Corrida: todos ao mesmo tempo; o primeiro com sinônimo válido vence e os
// outros são cancelados. Se todos falharem, cai para o banco local.
export async function buscarSinonimos(env, chaves, frase, palavra, excluir = []) {
  const lista = provedores(env, chaves, frase, palavra, excluir);
  if (lista.length) {
    const controladores = [];
    const tentativas = lista.map((p) =>
      comTimeout(p.chamar, controladores).then((texto) => {
        const sinonimos = limparResposta(texto, palavra, excluir);
        if (!sinonimos.length) throw new Error("resposta inválida");
        return { sinonimos, fonte: p.nome };
      })
    );
    try {
      const vencedor = await Promise.any(tentativas);
      for (const c of controladores) c.abort();
      return vencedor;
    } catch {
      // todas as IAs falharam ou demoraram: usa o banco local
    }
  }
  const doBanco = sinonimosDoBanco(palavra, excluir).slice(0, 5);
  return { sinonimos: doBanco, fonte: doBanco.length ? "banco" : null };
}

function json(corpo, status = 200) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export async function onRequestPost({ request, env }) {
  const ip = request.headers.get("CF-Connecting-IP") || "local";
  if (limitado(ip)) return json({ erro: "Muitos pedidos. Espere um pouco e tente de novo." }, 429);

  let corpo;
  try {
    corpo = await request.json();
  } catch {
    return json({ erro: "Pedido inválido." }, 400);
  }
  const frase = String(corpo.frase || "").slice(0, MAX_FRASE).trim();
  const palavra = String(corpo.palavra || "").slice(0, MAX_PALAVRA).trim();
  const excluir = Array.isArray(corpo.excluir)
    ? corpo.excluir.slice(0, 30).map((p) => String(p).slice(0, MAX_PALAVRA))
    : [];
  if (!frase || !palavra) return json({ erro: "Faltou a frase ou a palavra." }, 400);

  // Chaves do visitante: só para esta chamada. Não gravar, não logar,
  // não devolver na resposta.
  const chaveLimpa = (v) => (typeof v === "string" ? v.trim().slice(0, 200) : "");
  const chaves = {
    groq: chaveLimpa(corpo.chaves?.groq),
    nvidia: chaveLimpa(corpo.chaves?.nvidia),
  };

  const resultado = await buscarSinonimos(env, chaves, frase, palavra, excluir);
  return json(resultado);
}
