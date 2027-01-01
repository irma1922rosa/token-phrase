// Lógica pura da frase: separar palavras, preservar pontuação e maiúsculas,
// e ciclar sinônimos sem repetir a palavra atual.

export const PALAVRAS_DE_LIGACAO = new Set([
  "a", "o", "as", "os", "um", "uma", "uns", "umas", "de", "do", "da", "dos", "das",
  "em", "no", "na", "nos", "nas", "por", "pelo", "pela", "pelos", "pelas", "para",
  "com", "sem", "que", "e", "ou", "mas", "se", "ao", "aos", "à", "às", "eu", "tu",
  "ele", "ela", "nós", "vós", "eles", "elas", "me", "te", "lhe", "nos", "vos",
  "meu", "minha", "teu", "tua", "seu", "sua", "este", "esta", "esse", "essa",
  "aquele", "aquela", "isto", "isso", "aquilo", "já", "não", "sim", "foi", "era",
  "são", "está", "estão", "ser", "ter", "há", "como", "quando", "onde", "quem",
]);

// Separa a frase em pedaços: cada pedaço tem prefixo (pontuação inicial),
// núcleo (a palavra) e sufixo (pontuação final). Espaços viram separador.
export function tokenizar(frase) {
  const texto = String(frase || "").trim().replace(/\s+/g, " ");
  if (!texto) return [];
  return texto.split(" ").map((pedaco) => {
    const m = pedaco.match(/^([^\p{L}\p{N}]*)([\p{L}\p{N}][\p{L}\p{N}'’-]*)([^\p{L}\p{N}]*)$/u);
    if (!m) return { prefixo: "", nucleo: pedaco, sufixo: "", tocavel: false };
    const [, prefixo, nucleo, sufixo] = m;
    return {
      prefixo,
      nucleo,
      sufixo,
      tocavel: /[\p{L}]/u.test(nucleo) && !/^\d+$/.test(nucleo),
    };
  });
}

export function ehPalavraDeLigacao(palavra) {
  return PALAVRAS_DE_LIGACAO.has(String(palavra || "").toLowerCase());
}

// Aplica a maiúscula da palavra original no sinônimo:
// "Casa" -> "Lar", "CASA" -> "LAR", "casa" -> "lar".
export function ajustarCaixa(original, sinonimo) {
  const s = String(sinonimo || "");
  if (!s) return s;
  const letras = String(original || "").replace(/[^\p{L}]/gu, "");
  if (letras.length > 1 && letras === letras.toUpperCase()) return s.toUpperCase();
  if (letras && letras[0] === letras[0].toUpperCase() && letras[0] !== letras[0].toLowerCase()) {
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  return s.charAt(0).toLowerCase() + s.slice(1);
}

export function montarFrase(tokens, nucleos) {
  return tokens
    .map((t, i) => t.prefixo + (nucleos[i] ?? t.nucleo) + t.sufixo)
    .join(" ");
}

// Escolhe a próxima opção do ciclo: nunca repete a atual.
// opcoes: lista já conhecida; atual: palavra exibida agora; usadas: conjunto.
// Retorna { palavra, indice } ou null se precisa buscar opções novas.
export function proximaOpcao(opcoes, atual, usadas) {
  const norm = (p) => String(p || "").toLowerCase();
  const restantes = opcoes.filter((o) => !usadas.has(norm(o)) && norm(o) !== norm(atual));
  if (restantes.length) return restantes[0];
  return null;
}

// Quando não há opção nova, volta ao começo do ciclo (sem repetir a atual).
export function voltarAoCiclo(opcoes, atual) {
  const norm = (p) => String(p || "").toLowerCase();
  const outras = opcoes.filter((o) => norm(o) !== norm(atual));
  return outras.length ? outras[0] : null;
}
