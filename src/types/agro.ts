// Identificadores suportados para as culturas principais do diagnóstico visual
export type CropId = 'mandioca' | 'milho';

// Estrutura de cada classe fitossanitária definida em www/classes_campo.json
export interface DiseaseClassInfo {
  id: string;
  index: number;
  nome: string;
  nome_cientifico?: string;
  tipo: string;
  severidade: string;
  risco_clima: string;
  risco_sub: string;
  descricao: string;
  recomendacoes: string[];
  chat_query: string;
}

// Configuração de cultura individual (nome, arquivo ONNX e lista de classes)
export interface CropConfig {
  nome: string;
  modelo_arquivo: string;
  classes: DiseaseClassInfo[];
}

// Configuração global do pipeline ONNX e mapeamento das culturas
export interface ClassesCampoConfig {
  modelo_config: {
    input_size: number;
    layout: string;
    dtype: string;
    normalization: string;
    channels?: string[];
  };
  culturas: Record<CropId, CropConfig>;
}

// Registo da base de conhecimento agronômico offline (usado pelo Chat RAG local)
export interface AgroKnowledgeItem {
  id: string;
  culturas: string[];
  palavras_chave: string[];
  titulo: string;
  resposta: string;
}

// Predição individual ordenada por probabilidade
export interface RankedPrediction {
  cls: DiseaseClassInfo;
  prob: number;
}

// Resultado completo devolvido pelo motor de visão computacional no navegador
export interface DiagnosticResult {
  cultura: CropId;
  top: RankedPrediction;
  ranked: RankedPrediction[];
  usedOnnx: boolean;
  modelSource: 'public-onnx' | 'uploaded-onnx' | 'visual-screening';
  isUncertain: boolean;
  uncertaintyReason?: string;
  qualityIssue?: string;
  /** true = a foto não parece uma folha da cultura (modelo rejeitou) — a UI
   *  mostra um aviso amigável em vez de um diagnóstico. */
  foraDeEscopo?: boolean;
  preprocessedDataUrl: string;
  stats: {
    greenRatio: number;
    chlorosisRatio: number;
    necrosisRatio: number;
    rustRatio: number;
    blurScore: number;
    meanLum: number;
  };
}

// Registo guardado localmente no histórico do dispositivo (localStorage)
export interface HistoryRecord {
  id: string;
  titulo: string;
  cultura: string;
  culturaId?: CropId;
  classeId?: string;
  tipo?: string;
  confianca: number;
  data: string;
  timestamp?: string;
  talhao?: string;
  coords?: {lat: number; lon: number};
  provincia?: string;
  origem: string;
  isUncertain?: boolean;
  thumbnail?: string;
  chatQuery?: string;
  severidade?: number;
  synced?: boolean;
}
