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

// Diagnóstico por soma ponderada das respostas (FASE 6 — matemática corrigida).
//
// BUG CORRIGIDO: a versão antiga calculava o máximo possível de cada doença
// somando os pesos de TODAS as opções de TODAS as perguntas — incluindo opções
// contraditórias que o agricultor nunca poderia escolher em simultâneo (ex.:
// pesos de "murcha" e "pequena/definhada" somados juntos para CBB). Isso
// inflava o denominador e distorcía a pontuação relativa entre doenças.
//
// Regras corretas:
//   1. Só contam as perguntas RESPONDIDAS.
//   2. Respostas duplicadas à mesma pergunta: vale a última (mais recente).
//   3. Opções "não sei" (sem pesos) não distinguem doenças — a pergunta é
//      excluída tanto do numerador como do denominador.
//   4. Denominador de cada doença = soma, pelas perguntas respondidas, do
//      MELHOR peso único dessa doença em cada pergunta (máx por pergunta).
//   5. O resultado é um ÍNDICE DE COMPATIBILIDADE (0–1), não uma probabilidade
//      estatística — acima do limiar e sem empate no topo, a doença é proposta.
//   6. Empate no topo (mesma pontuação > 0) = inconclusivo (sistema honesto).
export function diagnosticarTriagem(cropId: string, respostas: TriagemResposta[]): TriagemResultado {
  const cultura = getCulturaTriagem(cropId);
  if (!cultura) throw new Error(`Cultura desconhecida na triagem: ${cropId}`);

  const pontos: Record<string, number> = {};
  const maximos: Record<string, number> = {};
  for (const d of cultura.doencas) {
    pontos[d.id] = 0;
    maximos[d.id] = 0;
  }

  // (1)+(2): última resposta de cada pergunta, ignorando ids desconhecidos
  const respostasValidas = new Map<string, string>();
  const perguntasPorId = new Map(cultura.perguntas.map((p) => [p.id, p]));
  for (const resposta of respostas) {
    if (perguntasPorId.has(resposta.questionId)) {
      respostasValidas.set(resposta.questionId, resposta.optionId);
    }
  }

  let perguntasUteis = 0;
  for (const [perguntaId, optionId] of respostasValidas) {
    const pergunta = perguntasPorId.get(perguntaId)!;
    const opcao = pergunta.opcoes.find((o) => o.id === optionId);
    if (!opcao) continue;
    // (3): "não sei" não contribui para nada
    if (Object.keys(opcao.pesos).length === 0) continue;
    perguntasUteis += 1;
    for (const [doencaId, peso] of Object.entries(opcao.pesos)) {
      if (doencaId in pontos) pontos[doencaId] += peso;
    }
    // (4): melhor peso único por pergunta entra no denominador
    for (const doencaId of Object.keys(pontos)) {
      const melhorPeso = Math.max(
        0,
        ...pergunta.opcoes.map((o) => o.pesos[doencaId] ?? 0),
      );
      maximos[doencaId] += melhorPeso;
    }
  }

  const ordenadas = cultura.doencas
    .map((d) => ({
      doenca: d,
      // (5): índice de compatibilidade — não é probabilidade estatística
      indice_compatibilidade: maximos[d.id] > 0 ? pontos[d.id] / maximos[d.id] : 0,
    }))
    .sort((a, b) => b.indice_compatibilidade - a.indice_compatibilidade);

  const melhor = ordenadas[0];
  const indice = Math.round((melhor?.indice_compatibilidade ?? 0) * 100) / 100;
  const segundo = ordenadas[1]?.indice_compatibilidade ?? 0;
  // (6): empate no topo com pontuação real = sintomas ambíguos
  const empateTopo = perguntasUteis > 0 && melhor.indice_compatibilidade > 0 && melhor.indice_compatibilidade === segundo;
  const confianca = indice;
  const inconclusivo =
    !melhor || perguntasUteis === 0 || empateTopo || pontos[melhor.doenca.id] === 0 || confianca < LIMIAR_CONFIANCA;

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
