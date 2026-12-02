// Motor de triagem guiada (Sistema Especialista — Fase 1 do plano)
// Calcula a probabilidade de cada doença com base nas respostas do questionário.
// Complementa o motor ONNX quando a inferência visual é incerta ou indisponível.
import triagemDataRaw from '../data/triagem.json';

const triagemData = triagemDataRaw as unknown as TriagemCultura[];

export interface TriagemDoenca {
  id: string;
  classe_id: string;
  nome: string;
  agente: string;
  vetor: string | null;
  controlo: string[];
  prevencao: string[];
}

export interface TriagemPergunta {
  id: string;
  texto: string;
  opcoes: {id: string; rotulo: string; ilustracao: string; pesos: Record<string, number>}[];
}

export interface TriagemCultura {
  id: string;
  nome: string;
  doencas: TriagemDoenca[];
  perguntas: TriagemPergunta[];
}

export interface TriagemResposta {
  questionId: string;
  optionId: string;
}

export interface TriagemResultado {
  doenca: TriagemDoenca | null;
  confianca: number;
  inconclusivo: boolean;
  severidadeIita: Record<number, string>;
}

const LIMIAR_CONFIANCA = 0.35;

export const ESCALA_SEVERIDADE_IITA: Record<number, string> = {
  1: 'Sem sintomas visíveis (planta aparentemente saudável)',
  2: 'Sintomas ligeiros em poucas folhas, sem impacto visível no crescimento',
  3: 'Sintomas moderados em várias folhas, leve redução do vigor',
  4: 'Sintomas severos, amarelecimento generalizado, perda de vigor evidente',
  5: 'Sintomas muito severos, planta desformada, nanismo ou morte de parte aérea',
};

export function getCulturaTriagem(cropId: string): TriagemCultura | null {
  return triagemData.find((c) => c.id === cropId) ?? null;
}

// Diagnóstico por soma ponderada das respostas, normalizada pelo máximo possível
// de cada doença; abaixo do limiar o resultado é considerado inconclusivo.
export function diagnosticarTriagem(cropId: string, respostas: TriagemResposta[]): TriagemResultado {
  const cultura = getCulturaTriagem(cropId);
  if (!cultura) throw new Error(`Cultura desconhecida na triagem: ${cropId}`);

  const pontos: Record<string, number> = {};
  const maximos: Record<string, number> = {};
  for (const d of cultura.doencas) {
    pontos[d.id] = 0;
    maximos[d.id] = 0;
  }

  for (const pergunta of cultura.perguntas) {
    for (const opcao of pergunta.opcoes) {
      for (const [doencaId, peso] of Object.entries(opcao.pesos)) {
        maximos[doencaId] = (maximos[doencaId] ?? 0) + peso;
      }
    }
  }

  for (const resposta of respostas) {
    const pergunta = cultura.perguntas.find((p) => p.id === resposta.questionId);
    const opcao = pergunta?.opcoes.find((o) => o.id === resposta.optionId);
    if (!opcao) continue;
    for (const [doencaId, peso] of Object.entries(opcao.pesos)) {
      if (doencaId in pontos) pontos[doencaId] += peso;
    }
  }

  const ordenadas = cultura.doencas
    .map((d) => ({doenca: d, prob: maximos[d.id] > 0 ? pontos[d.id] / maximos[d.id] : 0}))
    .sort((a, b) => b.prob - a.prob);

  const melhor = ordenadas[0];
  const confianca = Math.round((melhor?.prob ?? 0) * 100) / 100;
  const inconclusivo = !melhor || pontos[melhor.doenca.id] === 0 || confianca < LIMIAR_CONFIANCA;

  return {
    doenca: inconclusivo ? null : melhor.doenca,
    confianca,
    inconclusivo,
    severidadeIita: ESCALA_SEVERIDADE_IITA,
  };
}

// Texto completo para leitura por voz (TTS) no ecrã de resultado
export function textoVozTriagem(resultado: TriagemResultado, severidade?: number | null): string {
  if (resultado.inconclusivo || !resultado.doenca) {
    return 'Não foi possível identificar a doença com confiança. Repita o questionário com mais atenção aos sintomas, ou contacte o extensionista agrícola do seu município.';
  }
  const d = resultado.doenca;
  const partes = [
    `Resultado da triagem: ${d.nome}.`,
    `Agente causador: ${d.agente}.`,
    d.vetor ? `Transmissão por ${d.vetor}.` : '',
    severidade ? `Severidade estimada: nível ${severidade} de 5.` : '',
    'Ações imediatas recomendadas:',
    ...d.controlo.map((c, i) => `${i + 1}. ${c}.`),
    'Prevenção:',
    ...d.prevencao.map((p) => `${p}.`),
  ];
  return partes.filter(Boolean).join(' ');
}
