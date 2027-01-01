// Testes locais: node tools/test_site.mjs
import assert from "node:assert";
import { tokenizar, ajustarCaixa, montarFrase, proximaOpcao, voltarAoCiclo, ehPalavraDeLigacao } from "../logica.js";
import { sinonimosDoBanco, TOTAL_PALAVRAS } from "../sinonimos.js";
import { buscarSinonimos, limparResposta, provedores, onRequestPost } from "../functions/api/sinonimo.js";

let passaram = 0;
async function teste(nome, fn) {
  await fn();
  passaram++;
  console.log("ok -", nome);
}

// --- frase ---
await teste("tokenizar preserva pontuação", () => {
  const t = tokenizar("O cachorro feliz correu, rápido!");
  assert.deepEqual(t.map((x) => x.nucleo), ["O", "cachorro", "feliz", "correu", "rápido"]);
  assert.equal(t[3].sufixo, ",");
  assert.equal(t[4].sufixo, "!");
  assert.equal(montarFrase(t, t.map((x) => x.nucleo)), "O cachorro feliz correu, rápido!");
});

await teste("tokenizar com aspas e parênteses", () => {
  const t = tokenizar('Ele disse "oi" (baixinho).');
  assert.equal(t[2].prefixo, '"');
  assert.equal(t[2].nucleo, "oi");
  assert.equal(t[3].prefixo, "(");
  assert.equal(t[3].sufixo, ").");
});

await teste("maiúscula inicial e caixa alta preservadas", () => {
  assert.equal(ajustarCaixa("Casa", "lar"), "Lar");
  assert.equal(ajustarCaixa("CASA", "lar"), "LAR");
  assert.equal(ajustarCaixa("casa", "Lar"), "lar");
});

await teste("palavras de ligação reconhecidas", () => {
  assert.ok(ehPalavraDeLigacao("de"));
  assert.ok(ehPalavraDeLigacao("Que"));
  assert.ok(!ehPalavraDeLigacao("cachorro"));
});

await teste("ciclo não repete a atual nem as usadas", () => {
  const opcoes = ["alegre", "contente", "animado"];
  const usadas = new Set(["alegre"]);
  assert.equal(proximaOpcao(opcoes, "alegre", usadas), "contente");
  usadas.add("contente").add("animado");
  assert.equal(proximaOpcao(opcoes, "animado", usadas), null);
  assert.equal(voltarAoCiclo(opcoes, "animado"), "alegre");
});

// --- banco local ---
await teste("banco tem milhares de palavras", () => {
  assert.ok(TOTAL_PALAVRAS > 2000, `só ${TOTAL_PALAVRAS}`);
  console.log("   palavras no banco:", TOTAL_PALAVRAS);
});

await teste("banco responde e respeita exclusões", () => {
  const s = sinonimosDoBanco("feliz", ["alegre"]);
  assert.ok(s.length >= 2 && !s.includes("alegre") && !s.includes("feliz"));
  assert.deepEqual(sinonimosDoBanco("xyzqwerty"), []);
});

// --- validação da resposta da IA ---
await teste("limparResposta aceita lista e rejeita explicação", () => {
  const ok = limparResposta("alegre\ncontente\n- animado\n2. satisfeito", "feliz", []);
  assert.deepEqual(ok, ["alegre", "contente", "animado", "satisfeito"]);
  const ruim = limparResposta(
    "Claro! Um sinônimo possível para essa palavra seria alegre, porque mantém o sentido.",
    "feliz",
    []
  );
  assert.deepEqual(ruim, []);
  assert.deepEqual(limparResposta("feliz\nalegre", "feliz", ["alegre"]), []);
});

// --- corrida entre provedores (simulados) ---
function respostaChat(texto) {
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: texto } }] }) };
}
const espera = (ms, valor) => new Promise((r) => setTimeout(() => r(valor), ms));

await teste("corrida: um falha, um demora, um responde", async () => {
  globalThis.fetch = async (url) => {
    if (url.includes("groq")) throw new Error("fora do ar");
    if (url.includes("nvidia")) return espera(3000, respostaChat("contente"));
    throw new Error("url inesperada");
  };
  const env = { AI: { run: async () => espera(30, { response: "alegre\nanimado" }) } };
  const chaves = { groq: "chave-do-visitante", nvidia: "chave-do-visitante" };
  const inicio = Date.now();
  const r = await buscarSinonimos(env, chaves, "O menino feliz brincou.", "feliz", []);
  assert.equal(r.fonte, "cloudflare");
  assert.deepEqual(r.sinonimos, ["alegre", "animado"]);
  assert.ok(Date.now() - inicio < 1500, "não esperou o provedor lento");
});

await teste("corrida: Groq rápida vence", async () => {
  globalThis.fetch = async (url) => {
    if (url.includes("groq")) return espera(20, respostaChat("alegre"));
    return espera(2000, respostaChat("contente"));
  };
  const env = { AI: { run: async () => espera(2000, { response: "animado" }) } };
  const chaves = { groq: "chave-do-visitante", nvidia: "chave-do-visitante" };
  const r = await buscarSinonimos(env, chaves, "frase feliz", "feliz", []);
  assert.equal(r.fonte, "groq");
});

await teste("todas as IAs falham -> banco local", async () => {
  globalThis.fetch = async () => { throw new Error("sem rede"); };
  const env = { AI: { run: async () => { throw new Error("cota acabou"); } } };
  const chaves = { groq: "chave-do-visitante", nvidia: "chave-do-visitante" };
  const r = await buscarSinonimos(env, chaves, "A casa é grande.", "casa", []);
  assert.equal(r.fonte, "banco");
  assert.ok(r.sinonimos.includes("lar"));
});

await teste("sem chaves e sem binding -> só banco", async () => {
  assert.equal(provedores({}, {}, "f", "casa", []).length, 0);
  const r = await buscarSinonimos({}, {}, "A casa é grande.", "grande", []);
  assert.equal(r.fonte, "banco");
  assert.ok(r.sinonimos.length >= 3);
});

await teste("resposta inválida da IA cai para o banco", async () => {
  globalThis.fetch = async () => respostaChat("Desculpe, não consigo ajudar com isso agora.");
  const r = await buscarSinonimos({}, { groq: "chave-do-visitante" }, "casa bonita", "casa", []);
  assert.equal(r.fonte, "banco");
});

await teste("palavra sem sinônimo em lugar nenhum", async () => {
  const r = await buscarSinonimos({}, {}, "blorp zzz", "blorp", []);
  assert.deepEqual(r, { sinonimos: [], fonte: null });
});


await teste("chave do visitante é usada na chamada e não volta na resposta", async () => {
  let autorizacao = "";
  globalThis.fetch = async (url, opcoes) => {
    autorizacao = opcoes.headers.Authorization;
    return respostaChat("alegre");
  };
  const pedido = new Request("https://exemplo.test/api/sinonimo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      frase: "O menino feliz brincou.",
      palavra: "feliz",
      excluir: [],
      chaves: { groq: "chave-secreta-do-visitante", nvidia: "" },
    }),
  });
  const resp = await onRequestPost({ request: pedido, env: {} });
  const texto = await resp.text();
  assert.equal(autorizacao, "Bearer chave-secreta-do-visitante");
  assert.ok(!texto.includes("chave-secreta-do-visitante"), "chave vazou na resposta");
  assert.equal(JSON.parse(texto).fonte, "groq");
});

await teste("chave no ambiente é ignorada; sem chave do visitante, provedor é pulado", async () => {
  let chamouRede = false;
  globalThis.fetch = async () => { chamouRede = true; return respostaChat("alegre"); };
  const envComChave = { GROQ_API_KEY: "nao-deve-ser-usada", NVIDIA_API_KEY: "nao-deve-ser-usada" };
  assert.equal(provedores(envComChave, {}, "f", "casa", []).length, 0);
  const r = await buscarSinonimos(envComChave, {}, "A casa é grande.", "casa", []);
  assert.equal(r.fonte, "banco");
  assert.equal(chamouRede, false);
});

console.log(`\n${passaram} testes passaram.`);
