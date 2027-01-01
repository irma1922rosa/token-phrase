import { tokenizar, ehPalavraDeLigacao, ajustarCaixa, montarFrase, proximaOpcao, voltarAoCiclo } from "./logica.js";
import { sinonimosDoBanco } from "./sinonimos.js";

const $ = (id) => document.getElementById(id);
const NOMES_FONTE = { groq: "Groq", nvidia: "NVIDIA", cloudflare: "Cloudflare Workers AI", banco: "banco local" };

let tokens = [];
let nucleos = [];        // palavra exibida em cada posição
let estados = [];        // por posição: { original, opcoes, usadas:Set }
let historico = [];      // pilha para desfazer (cópias de nucleos)

// Chaves do visitante: ficam só no navegador dele (localStorage), nunca
// são mostradas de volta na tela e vão no pedido só para a chamada da hora.
const LS_GROQ = "token-phrase:chave-groq";
const LS_NVIDIA = "token-phrase:chave-nvidia";
const chavesVisitante = { groq: "", nvidia: "" };
try {
  chavesVisitante.groq = localStorage.getItem(LS_GROQ) || "";
  chavesVisitante.nvidia = localStorage.getItem(LS_NVIDIA) || "";
} catch { /* navegador sem localStorage: chaves valem só nesta visita */ }

function mostrarEstadoChaves() {
  const salvas = [];
  if (chavesVisitante.groq) salvas.push("Groq");
  if (chavesVisitante.nvidia) salvas.push("NVIDIA");
  $("chaves-estado").textContent = salvas.length
    ? `Chave salva neste navegador: ${salvas.join(" e ")}.`
    : "Nenhuma chave salva — o site usa a IA da Cloudflare e o banco local.";
  $("chave-groq").placeholder = chavesVisitante.groq
    ? "•••••••• (salva neste navegador — cole outra para trocar)"
    : "Cole sua chave da Groq (opcional)";
  $("chave-nvidia").placeholder = chavesVisitante.nvidia
    ? "•••••••• (salva neste navegador — cole outra para trocar)"
    : "Cole sua chave da NVIDIA (opcional)";
}

function ligarCampoChave(id, nome, lsChave) {
  $(id).addEventListener("input", (e) => {
    const valor = e.target.value.trim();
    if (!valor) return; // apagar o campo não apaga a chave; use o botão
    chavesVisitante[nome] = valor;
    try { localStorage.setItem(lsChave, valor); } catch { /* só nesta visita */ }
    mostrarEstadoChaves();
  });
  $(id).addEventListener("change", (e) => { e.target.value = ""; });
}

function fraseAtual() {
  return montarFrase(tokens, nucleos);
}

function desenhar() {
  const caixa = $("palavras");
  caixa.innerHTML = "";
  tokens.forEach((t, i) => {
    if (t.prefixo) {
      const s = document.createElement("span");
      s.className = "pontuacao";
      s.textContent = t.prefixo;
      caixa.appendChild(s);
    }
    const b = document.createElement("button");
    b.type = "button";
    b.className = "palavra";
    if (ehPalavraDeLigacao(t.nucleo)) b.classList.add("ligacao");
    if (nucleos[i] !== t.nucleo) b.classList.add("trocada");
    b.textContent = nucleos[i];
    b.title = "Toque para trocar por um sinônimo";
    b.addEventListener("click", () => trocar(i, b));
    caixa.appendChild(b);
    if (t.sufixo) {
      const s = document.createElement("span");
      s.className = "pontuacao";
      s.textContent = t.sufixo;
      caixa.appendChild(s);
    }
  });
  $("resultado").textContent = fraseAtual();
  $("desfazer").disabled = historico.length === 0;
}

function avisar(texto) {
  $("aviso").textContent = texto || "";
}

async function pedirSinonimos(palavra, excluir) {
  try {
    const resp = await fetch("/api/sinonimo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        frase: fraseAtual(),
        palavra,
        excluir,
        chaves: { groq: chavesVisitante.groq, nvidia: chavesVisitante.nvidia },
      }),
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const dados = await resp.json();
    if (Array.isArray(dados.sinonimos) && dados.sinonimos.length) return dados;
    throw new Error("sem sinônimos");
  } catch {
    // Sem backend (ex.: abrindo o arquivo direto) ou API fora do ar: banco local.
    const doBanco = sinonimosDoBanco(palavra, excluir).slice(0, 5);
    return { sinonimos: doBanco, fonte: doBanco.length ? "banco" : null };
  }
}

async function trocar(i, botao) {
  const t = tokens[i];
  if (!t.tocavel || ehPalavraDeLigacao(t.nucleo)) {
    avisar(`“${t.nucleo}” é palavra de ligação — trocar ela quebraria a frase. Toque numa palavra de conteúdo.`);
    return;
  }
  const estado = estados[i];
  const atual = nucleos[i].toLowerCase();

  // Já temos opções novas guardadas? Usa sem chamar a API de novo.
  let proxima = proximaOpcao(estado.opcoes, atual, estado.usadas);
  let fonte = null;

  if (!proxima) {
    botao.classList.add("carregando");
    botao.disabled = true;
    avisar("Procurando sinônimo…");
    const excluir = [t.nucleo, ...estado.usadas];
    const dados = await pedirSinonimos(t.nucleo, excluir);
    botao.classList.remove("carregando");
    botao.disabled = false;
    fonte = dados.fonte;
    for (const s of dados.sinonimos) {
      if (!estado.opcoes.some((o) => o.toLowerCase() === s.toLowerCase())) estado.opcoes.push(s);
    }
    proxima = proximaOpcao(estado.opcoes, atual, estado.usadas);
    if (!proxima) proxima = voltarAoCiclo(estado.opcoes, atual);
    if (!proxima) {
      avisar(`Não achei um sinônimo bom para “${t.nucleo}” nessa frase. Tente outra palavra.`);
      return;
    }
    // Junta também o banco local ao ciclo, para os próximos toques variarem mais.
    for (const s of sinonimosDoBanco(t.nucleo, [t.nucleo])) {
      if (!estado.opcoes.some((o) => o.toLowerCase() === s.toLowerCase())) estado.opcoes.push(s);
    }
  }

  historico.push([...nucleos]);
  estado.usadas.add(proxima.toLowerCase());
  nucleos[i] = ajustarCaixa(t.nucleo, proxima);
  avisar("");
  if (fonte && NOMES_FONTE[fonte]) $("fonte").textContent = `Último sinônimo veio de: ${NOMES_FONTE[fonte]}.`;
  desenhar();
}

$("form-frase").addEventListener("submit", (e) => {
  e.preventDefault();
  const frase = $("entrada").value.trim();
  if (!frase) return;
  tokens = tokenizar(frase);
  nucleos = tokens.map((t) => t.nucleo);
  estados = tokens.map((t) => ({ original: t.nucleo, opcoes: [], usadas: new Set() }));
  historico = [];
  $("area").hidden = false;
  $("fonte").textContent = "";
  avisar("Toque numa palavra para trocar por um sinônimo.");
  desenhar();
});

$("copiar").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(fraseAtual());
    avisar("Frase copiada! 📋");
  } catch {
    avisar("Não consegui copiar automaticamente — selecione a frase resultante e copie.");
  }
});

$("desfazer").addEventListener("click", () => {
  if (!historico.length) return;
  nucleos = historico.pop();
  desenhar();
});

$("restaurar").addEventListener("click", () => {
  historico.push([...nucleos]);
  nucleos = tokens.map((t) => t.nucleo);
  estados = tokens.map((t) => ({ original: t.nucleo, opcoes: [], usadas: new Set() }));
  desenhar();
});

ligarCampoChave("chave-groq", "groq", LS_GROQ);
ligarCampoChave("chave-nvidia", "nvidia", LS_NVIDIA);
mostrarEstadoChaves();

$("apagar-chaves").addEventListener("click", () => {
  chavesVisitante.groq = "";
  chavesVisitante.nvidia = "";
  try {
    localStorage.removeItem(LS_GROQ);
    localStorage.removeItem(LS_NVIDIA);
  } catch { /* nada a apagar */ }
  $("chave-groq").value = "";
  $("chave-nvidia").value = "";
  mostrarEstadoChaves();
  avisar("Chaves apagadas deste navegador.");
});
