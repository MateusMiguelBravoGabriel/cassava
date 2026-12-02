import baseAgronomicaJson from '../../www/base_agronomica_offline.json';
import type {AgroKnowledgeItem, CropId} from '../types/agro';

// Base de conhecimento agronômico embutida para consulta 100% offline
const AGRO_BASE = baseAgronomicaJson as AgroKnowledgeItem[];

// Palavras comuns ignoradas na pesquisa para evitar ruído na pontuação
const STOPWORDS = new Set([
  'de', 'da', 'do', 'das', 'dos', 'na', 'no', 'nas', 'nos', 'em', 'com',
  'para', 'por', 'que', 'como', 'uma', 'um', 'uns', 'umas', 'os', 'as',
  'ao', 'aos', 'ou', 'se', 'tem', 'esta', 'estao', 'meu', 'minha', 'meus',
  'fica', 'ficam', 'muito', 'muita', 'sobre', 'entre', 'qual', 'quais',
]);

// Grupos de sinónimos populares e técnicos do campo para expandir a pesquisa
const SYNONYM_GROUPS = [
  ['mandioca', 'macaxeira', 'aipim', 'manihot'],
  ['milho', 'zea'],
  ['amarelo', 'amarela', 'amarelecimento', 'clorose', 'clorotico'],
  ['murcha', 'murcho', 'murchando', 'seca', 'secando'],
  ['raiz', 'raizes', 'tuberculo', 'tuberculos', 'polpa'],
  ['maniva', 'manivas', 'estaca', 'estacas'],
  ['praga', 'inseto', 'bicho', 'lagarta', 'broca'],
  ['fungo', 'fungos', 'mancha', 'manchas', 'ferrugem', 'mofo', 'pustula'],
  ['virus', 'virose', 'mosaico', 'estriado'],
  ['bacteria', 'bacteriose', 'goma', 'exsudacao'],
  ['adubo', 'deficiencia', 'nutriente', 'nutrientes', 'falta', 'carencia'],
  ['biologico', 'trichoderma', 'beauveria', 'bacillus', 'mip'],
  ['calcario', 'calagem', 'acidez', 'ph'],
];

// Devolve todos os guias agronômicos disponíveis offline
export function getAgroBase(): AgroKnowledgeItem[] {
  return AGRO_BASE;
}

// Remove acentos e converte o texto para minúsculas para comparação robusta
export function normalizeText(text: string): string {
  return (text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

// Separa a pergunta em termos relevantes filtrando palavras curtas e stopwords
export function tokenizeRag(query: string): string[] {
  const norm = normalizeText(query);
  const matches = norm.match(/[a-z0-9]{2,}/g) || [];
  return matches.filter((t) => !STOPWORDS.has(t));
}

// Adiciona sinónimos agronômicos relacionados aos termos digitados pelo agricultor
export function expandSynonyms(tokens: string[]): string[] {
  const seen = new Set(tokens);
  const out = [...tokens];
  for (const tk of tokens) {
    for (const group of SYNONYM_GROUPS) {
      if (group.includes(tk)) {
        for (const syn of group) {
          if (!seen.has(syn)) {
            seen.add(syn);
            out.push(syn);
          }
        }
      }
    }
  }
  return out;
}

// Pesquisa local ranqueada (RAG offline) por título, palavras-chave, cultura e resposta
export function searchOfflineAgronomy(
  query: string,
  preferredCrop?: CropId
): AgroKnowledgeItem[] {
  const baseTokens = tokenizeRag(query);
  if (baseTokens.length === 0) return [];

  const expanded = expandSynonyms(baseTokens);
  const baseSet = new Set(baseTokens);

  const scored = AGRO_BASE.map((item) => {
    const titulo = normalizeText(item.titulo);
    const resp = normalizeText(item.resposta);
    const pals = item.palavras_chave.map(normalizeText);
    const cults = item.culturas.map(normalizeText);

    let score = 0;
    // Dá prioridade contextual à cultura selecionada no topo do painel
    if (preferredCrop && cults.includes(preferredCrop)) {
      score += cults.length < 5 ? 3.5 : 1.0;
    }

    // Termos exatos pesam 1.0 e sinónimos expandidos pesam 0.55
    for (const tk of expanded) {
      const weight = baseSet.has(tk) ? 1.0 : 0.55;
      if (titulo.includes(tk)) score += 4.5 * weight;
      if (pals.some((p) => p === tk || p.includes(tk))) score += 3.5 * weight;
      if (cults.includes(tk)) score += 3.0 * weight;
      if (resp.includes(tk)) score += 1.4 * weight;
    }

    return {item, score};
  })
    .filter((entry) => entry.score > 2.0)
    .sort((a, b) => b.score - a.score);

  // Devolve até os 4 guias mais relevantes
  return scored.slice(0, 4).map((entry) => entry.item);
}
