import conhecimentoRagJson from '../data/conhecimento_rag.json';
import {CropId} from '../types/agro';
import {expandSynonyms, normalizeText, searchOfflineAgronomy, tokenizeRag} from './offlineChat';

// Chunk de conhecimento da base RAG (fragments curados de manuais fitossanitários)
interface ChunkConhecimento {
  id: string;
  culturas: string[];
  topicos: string[];
  titulo: string;
  texto: string;
  palavras_chave: string[];
  origem: string;
}

const CHUNKS = conhecimentoRagJson as unknown as ChunkConhecimento[];

// Parâmetros clássicos do BM25 (k1 controla a saturação de termos, b o comprimento do documento)
const BM25_K1 = 1.5;
const BM25_B = 0.75;
const SCORE_MINIMO = 1.0;

interface ChunkIndexado {
  chunk: ChunkConhecimento;
  termos: string[];
  freq: Map<string, number>;
  comprimento: number;
}

// Índice invertido leve construído uma única vez no arranque (offline-first)
const INDICE: ChunkIndexado[] = CHUNKS.map((chunk) => {
  const termos = tokenizeRag(
    [chunk.titulo, chunk.palavras_chave.join(' '), chunk.texto, chunk.topicos.join(' ')].join(' '),
  );
  const freq = new Map<string, number>();
  for (const t of termos) freq.set(t, (freq.get(t) || 0) + 1);
  return {chunk, termos, freq, comprimento: termos.length};
});

const COMPRIMENTO_MEDIO =
  INDICE.reduce((acc, c) => acc + c.comprimento, 0) / Math.max(1, INDICE.length);

// IDF do BM25 com suavização e a mesma tolerância morfológica da correspondência
// (termos como "cinzentas" herdam a raridade do "cinzento" indexado)
function idf(termo: string): number {
  const n = INDICE.filter((c) => frequenciaNoChunk(termo, c) > 0).length;
  if (n === 0) return 0;
  return Math.log(1 + (INDICE.length - n + 0.5) / (n + 0.5));
}

// Tamanho do prefixo comum entre dois termos
function prefixoComum(a: string, b: string): number {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

// Frequência do termo no chunk com tolerância morfológica (prefixo comum ≥ 5 carateres,
// cobre plurais e variações como "queimadas"/"queimada" ou "cinzentas"/"cinzento")
function frequenciaNoChunk(termo: string, entry: ChunkIndexado): number {
  const exata = entry.freq.get(termo);
  if (exata) return exata;
  if (termo.length < 5) return 0;
  for (const [t, f] of entry.freq) {
    if (t.length >= 4 && prefixoComum(t, termo) >= 5) return f;
  }
  return 0;
}

// Recuperação BM25 sobre os chunks, com bónus para a cultura ativa e correspondência de tópicos
export function recuperarChunks(
  query: string,
  preferredCrop?: CropId,
  limite = 3,
): {chunk: ChunkConhecimento; score: number}[] {
  const baseTokens = tokenizeRag(query);
  if (baseTokens.length === 0) return [];

  const expanded = expandSynonyms(baseTokens);
  const baseSet = new Set(baseTokens);
  const cropAlvo = preferredCrop ? normalizeText(preferredCrop) : null;

  const scored = INDICE.map((entry) => {
    let score = 0;
    for (const tk of expanded) {
      const f = frequenciaNoChunk(tk, entry);
      if (!f) continue;
      const peso = baseSet.has(tk) ? 1.0 : 0.4;
      // Bónus de título/palavras-chave só para termos originais da pergunta:
      // sinónimos expandidos não podem promover um chunk só por causa do título
      const noTitulo = baseSet.has(tk) && normalizeText(entry.chunk.titulo).includes(tk);
      const naPalavraChave =
        baseSet.has(tk) && entry.chunk.palavras_chave.some((p) => normalizeText(p).includes(tk));
      const bonus = noTitulo ? 1.6 : naPalavraChave ? 1.25 : 1.0;
      score +=
        peso *
        bonus *
        idf(tk) *
        ((f * (BM25_K1 + 1)) /
          (f + BM25_K1 * (1 - BM25_B + BM25_B * (entry.comprimento / COMPRIMENTO_MEDIO))));
    }
    // O bónus de cultura só se aplica quando o chunk também matcheia termos da pergunta
    if (
      score > 0 &&
      cropAlvo &&
      entry.chunk.culturas.map(normalizeText).includes(cropAlvo)
    ) {
      score += 1.5;
    }
    return {chunk: entry.chunk, score};
  })
    .filter((entry) => entry.score > SCORE_MINIMO)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, limite);
}

export interface RespostaRag {
  titulo: string;
  corpo: string;
  fontes: string[];
  confianca: 'alta' | 'media' | 'baixa';
}

// Consulta híbrida: BM25 sobre os chunks + guias locais existentes, devolvendo resposta composta
export function consultarChatRag(query: string, preferredCrop?: CropId): RespostaRag | null {
  const hits = recuperarChunks(query, preferredCrop, 3);
  if (hits.length === 0) return null;

  const melhor = hits[0];
  const fontes = Array.from(new Set(hits.map((h) => h.chunk.origem)));

  // Resposta principal: o chunk mais relevante; secções seguintes complementam
  const secoes = hits
    .slice(1)
    .filter((h) => h.score > melhor.score * 0.45)
    .map((h) => `▪ ${h.chunk.titulo}: ${h.chunk.texto}`);

  const corpo = [melhor.chunk.texto, ...secoes].join('\n\n');

  const confianca = melhor.score > 6 ? 'alta' : melhor.score > 2.5 ? 'media' : 'baixa';

  return {
    titulo: `${melhor.chunk.titulo} · ${melhor.chunk.culturas.join(', ')}`,
    corpo,
    fontes,
    confianca,
  };
}

// Guias locais existentes que complementam a resposta RAG (mantém a lista do chat)
export function guiasComplementares(query: string, preferredCrop?: CropId) {
  return searchOfflineAgronomy(query, preferredCrop);
}

// Contexto textual para aumentar o prompt de um LLM online (ex.: Gemini) quando houver internet
export function contextoParaModelo(query: string, preferredCrop?: CropId): string {
  const hits = recuperarChunks(query, preferredCrop, 4);
  if (hits.length === 0) return '';
  return hits
    .map(
      (h, i) =>
        `[${i + 1}] ${h.chunk.titulo} (origem: ${h.chunk.origem})\n${h.chunk.texto}`,
    )
    .join('\n\n');
}
