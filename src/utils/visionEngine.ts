import * as ort from 'onnxruntime-web';
import classesCampoJson from '../../www/classes_campo.json';
import type {ClassesCampoConfig, CropId, DiagnosticResult, RankedPrediction} from '../types/agro';

// Configuração das classes e parâmetros do modelo carregada de classes_campo.json
const CLASSES_CONFIG = classesCampoJson as ClassesCampoConfig;
// Cache em memória das sessões ONNX Runtime Web já inicializadas por cultura
const sessionCache: Partial<Record<CropId, ort.InferenceSession>> = {};
// Origem de cada sessão carregada (pasta pública ou upload manual do utilizador)
const sessionSourceCache: Partial<Record<CropId, 'public-onnx' | 'uploaded-onnx'>> = {};

// Devolve o dicionário completo de classes fitossanitárias
export function getClassesConfig(): ClassesCampoConfig {
  return CLASSES_CONFIG;
}

// Indica se já existe um modelo ONNX carregado para a cultura selecionada
export function hasLoadedOnnxSession(crop: CropId): 'public-onnx' | 'uploaded-onnx' | null {
  return sessionSourceCache[crop] ?? null;
}

// Gera uma miniatura quadrada comprimida (JPEG 96x96) para exibir no histórico local
export function createLeafThumbnailDataUrl(imgEl: HTMLImageElement, size = 96): string {
  try {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    if (!ctx) return '';
    const sw = imgEl.naturalWidth || imgEl.width || size;
    const sh = imgEl.naturalHeight || imgEl.height || size;
    const side = Math.min(sw, sh);
    const sx = Math.floor((sw - side) / 2);
    const sy = Math.floor((sh - side) / 2);
    ctx.drawImage(imgEl, sx, sy, side, side, 0, 0, size, size);
    return c.toDataURL('image/jpeg', 0.65);
  } catch {
    return '';
  }
}

/**
 * Gera imagem de folha em Canvas para demonstração e operação 100% offline
 * sem depender de URLs externas sujeitas a falhas de rede.
 */
export function drawLeafSampleDataUrl(crop: CropId): string {
  const c = document.createElement('canvas');
  c.width = 640;
  c.height = 420;
  const ctx = c.getContext('2d');
  if (!ctx) return '';

  const g = ctx.createLinearGradient(0, 0, 640, 420);
  g.addColorStop(0, '#1e4620');
  g.addColorStop(1, '#3b7a3d');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 640, 420);

  if (crop === 'mandioca') {
    ctx.fillStyle = '#2d6e32';
    for (let i = -2; i <= 2; i++) {
      ctx.save();
      ctx.translate(320, 340);
      ctx.rotate(i * 0.36);
      ctx.beginPath();
      ctx.ellipse(0, -140, 34, 150, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#9be06b';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -270);
      ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = 'rgba(232, 214, 65, 0.58)';
    [
      [290, 180, 26],
      [350, 210, 22],
      [250, 220, 18],
      [320, 130, 20],
    ].forEach(([x, y, r]) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    });
  } else {
    ctx.fillStyle = '#2b6a2e';
    ctx.beginPath();
    ctx.moveTo(40, 290);
    ctx.quadraticCurveTo(320, 90, 600, 180);
    ctx.quadraticCurveTo(320, 260, 40, 350);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#b4e38c';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(50, 320);
    ctx.quadraticCurveTo(320, 170, 590, 185);
    ctx.stroke();
    ctx.fillStyle = 'rgba(155, 132, 95, 0.85)';
    [
      [240, 195, 62, 14],
      [350, 175, 74, 15],
      [430, 195, 52, 12],
    ].forEach(([x, y, w, h]) => {
      ctx.fillRect(x, y, w, h);
    });
  }

  return c.toDataURL('image/jpeg', 0.9);
}

// Estrutura de saída do pré-processamento contendo tensor NCHW e estatísticas da folha
export interface PreparedFieldPhoto {
  tensorData: Float32Array;
  dims: [number, number, number, number];
  preprocessedDataUrl: string;
  stats: {
    greenRatio: number;
    chlorosisRatio: number;
    necrosisRatio: number;
    rustRatio: number;
    darkLesionRatio: number;
    patchiness: number;
    streakScore: number;
    blurScore: number;
    meanLum: number;
  };
}

/**
 * Pré-processamento de foto real de campo:
 * 1) Recorte central quadrado 224x224
 * 2) Medição de nitidez (desfoque) e luminosidade média
 * 3) Compensação suave de exposição preservando matiz (evita distorcer amarelo vs marrom)
 * 4) Conversão para Float32Array NCHW [1, 3, 224, 224] normalizado [0..1]
 */
export function prepararFotoCampo(
  imgEl: HTMLImageElement,
  targetSize = CLASSES_CONFIG.modelo_config.input_size || 224
): PreparedFieldPhoto {
  const canvas = document.createElement('canvas');
  canvas.width = targetSize;
  canvas.height = targetSize;
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) {
    throw new Error('Contexto Canvas 2D indisponível.');
  }

  // Calcula recorte central quadrado para não deformar proporções da folha
  const sw = imgEl.naturalWidth || imgEl.width || targetSize;
  const sh = imgEl.naturalHeight || imgEl.height || targetSize;
  const side = Math.min(sw, sh);
  const sx = Math.floor((sw - side) / 2);
  const sy = Math.floor((sh - side) / 2);

  ctx.drawImage(imgEl, sx, sy, side, side, 0, 0, targetSize, targetSize);
  const imgData = ctx.getImageData(0, 0, targetSize, targetSize);
  const data = imgData.data;
  const totalPixels = targetSize * targetSize;

  // Analisa luminância mínima, máxima e média da imagem
  let minLum = 255;
  let maxLum = 0;
  let sumLum = 0;
  const lums = new Float32Array(totalPixels);

  for (let p = 0; p < totalPixels; p++) {
    const i = p * 4;
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    lums[p] = lum;
    sumLum += lum;
    if (lum < minLum) minLum = lum;
    if (lum > maxLum) maxLum = lum;
  }

  const meanLum = sumLum / totalPixels;

  // Gradiente médio horizontal+vertical como estimativa de nitidez (evita falsos positivos em foto desfocada)
  let gradSum = 0;
  let gradCnt = 0;
  for (let y = 1; y < targetSize - 1; y += 2) {
    for (let x = 1; x < targetSize - 1; x += 2) {
      const idx = y * targetSize + x;
      const gx = Math.abs(lums[idx + 1] - lums[idx - 1]);
      const gy = Math.abs(lums[idx + targetSize] - lums[idx - targetSize]);
      gradSum += gx + gy;
      gradCnt++;
    }
  }
  const blurScore = gradCnt > 0 ? gradSum / gradCnt : 0;

  // Compensação proporcional apenas em fotos subexpostas ou com baixo contraste
  const span = maxLum - minLum;
  const needsBoost = maxLum < 165 || span < 95;
  const gain = needsBoost ? Math.min(1.38, Math.max(1.0, 195 / Math.max(60, maxLum))) : 1.0;

  // Aloca tensor NCHW [1, 3, H, W] separado em planos R, G e B
  const nchw = new Float32Array(3 * totalPixels);
  const planeG = totalPixels;
  const planeB = totalPixels * 2;

  let greenCnt = 0;
  let chlorosisCnt = 0;
  let necrosisCnt = 0;
  let rustCnt = 0;
  let darkLesionCnt = 0;

  // Grade 14x14 (células de 16x16) para distinguir manchas isoladas/pústulas vs mosaico uniforme
  const gridDim = 14;
  const blockSize = Math.floor(targetSize / gridDim);
  const blockLesion = new Float32Array(gridDim * gridDim);
  const blockChlorosis = new Float32Array(gridDim * gridDim);

  // Medição de alongamento horizontal vs vertical de bordas de lesão
  let streakDiffSum = 0;

  for (let y = 0; y < targetSize; y++) {
    const gy = Math.min(gridDim - 1, Math.floor(y / blockSize));
    for (let x = 0; x < targetSize; x++) {
      const p = y * targetSize + x;
      const i = p * 4;
      const r = Math.max(0, Math.min(255, data[i] * gain));
      const g = Math.max(0, Math.min(255, data[i + 1] * gain));
      const b = Math.max(0, Math.min(255, data[i + 2] * gain));

      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;

      // Normalização linear para faixa [0..1] esperada pelo modelo ONNX
      nchw[p] = r / 255.0;
      nchw[planeG + p] = g / 255.0;
      nchw[planeB + p] = b / 255.0;

      const gx = Math.min(gridDim - 1, Math.floor(x / blockSize));
      const cell = gy * gridDim + gx;

      // Classificação cromática auxiliar para controlo de qualidade e pré-triagem
      const isGreen = g > r * 1.06 && g > b * 1.08 && g > 48;
      const isChlorosis = r > 130 && g > 120 && b < 115 && r >= g * 0.86;
      const isRust = r > 115 && g >= 55 && g <= 118 && b < 75 && r > g * 1.28;
      const isDarkWater = r < 82 && g < 84 && b < 75 && Math.abs(r - g) < 22;
      const isNecrosis = !isGreen && !isChlorosis && !isRust && r > b * 1.12 && r > 65 && g < 138;

      if (isGreen) greenCnt++;
      else if (isChlorosis) {
        chlorosisCnt++;
        blockChlorosis[cell]++;
      } else if (isRust) {
        rustCnt++;
        blockLesion[cell]++;
      } else if (isDarkWater) {
        darkLesionCnt++;
        blockLesion[cell]++;
      } else if (isNecrosis) {
        necrosisCnt++;
        blockLesion[cell]++;
      }

      if (x > 0 && y > 0 && (isNecrosis || isRust || isDarkWater)) {
        const leftL = lums[p - 1];
        const upL = lums[p - targetSize];
        streakDiffSum += Math.abs(Math.abs(lums[p] - leftL) - Math.abs(lums[p] - upL));
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);

  // Calcula concentração espacial das lesões na grade 14x14
  const cellArea = blockSize * blockSize;
  let activeBlocks = 0;
  let denseBlocks = 0;
  for (let c = 0; c < gridDim * gridDim; c++) {
    const frac = (blockLesion[c] + blockChlorosis[c]) / cellArea;
    if (frac > 0.08) activeBlocks++;
    if (frac > 0.35) denseBlocks++;
  }
  const patchiness = activeBlocks > 0 ? denseBlocks / activeBlocks : 0;
  const totalLesionPx = Math.max(1, necrosisCnt + rustCnt + darkLesionCnt);
  const streakScore = streakDiffSum / (totalLesionPx * 25.0);

  return {
    tensorData: nchw,
    dims: [1, 3, targetSize, targetSize],
    preprocessedDataUrl: canvas.toDataURL('image/png'),
    stats: {
      greenRatio: greenCnt / totalPixels,
      chlorosisRatio: chlorosisCnt / totalPixels,
      necrosisRatio: necrosisCnt / totalPixels,
      rustRatio: rustCnt / totalPixels,
      darkLesionRatio: darkLesionCnt / totalPixels,
      patchiness,
      streakScore,
      blurScore,
      meanLum,
    },
  };
}

// Converte logits brutos da rede neural em probabilidades normalizadas (soma = 1)
function softmax(logits: number[]): number[] {
  const maxVal = Math.max(...logits);
  const exps = logits.map((v) => Math.exp(v - maxVal));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  return exps.map((e) => e / sum);
}

// Verifica se o ficheiro modelo_<cultura>.onnx existe na pasta pública sem erro HTML
export async function checkOnnxModelAvailable(crop: CropId): Promise<boolean> {
  if (sessionCache[crop]) return true;
  // Caminho RELATIVO — compatível com base: './' do Vite e com o WebView Capacitor
  const modelPath = `modelo_${crop}.onnx`;
  try {
    const res = await fetch(modelPath, {method: 'HEAD'});
    const contentType = res.headers.get('content-type') || '';
    return res.ok && !contentType.includes('text/html');
  } catch {
    return false;
  }
}

// Carrega e valida um ficheiro .onnx enviado manualmente pelo utilizador
export async function loadCustomOnnxModel(
  crop: CropId,
  file: File
): Promise<{ok: boolean; message: string}> {
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const session = await ort.InferenceSession.create(bytes, {
      executionProviders: ['wasm'],
    });
    // Testa o modelo com tensor sintético 224x224 para garantir compatibilidade de saída
    const expectedClasses = CLASSES_CONFIG.culturas[crop].classes.length;
    const size = CLASSES_CONFIG.modelo_config.input_size || 224;
    const dummy = new Float32Array(3 * size * size).fill(0.5);
    const out = await session.run({
      [session.inputNames[0]]: new ort.Tensor('float32', dummy, [1, 3, size, size]),
    });
    const outLen = (out[session.outputNames[0]].data as Float32Array).length;
    if (outLen !== expectedClasses) {
      await session.release();
      return {
        ok: false,
        message: `Modelo incompatível com ${crop}: saída tem ${outLen} classes, esperado ${expectedClasses} em classes_campo.json.`,
      };
    }
    sessionCache[crop] = session;
    sessionSourceCache[crop] = 'uploaded-onnx';
    return {
      ok: true,
      message: `Modelo ${file.name} validado (${expectedClasses} classes, entrada [1,3,${size},${size}]).`,
    };
  } catch (err) {
    return {
      ok: false,
      message: `Falha ao validar modelo ONNX: ${err instanceof Error ? err.message : 'arquivo inválido'}.`,
    };
  }
}

// Obtém a sessão ONNX em cache ou tenta inicializar a partir de /modelo_<cultura>.onnx
async function getOrCreateSession(crop: CropId): Promise<ort.InferenceSession | null> {
  if (sessionCache[crop]) return sessionCache[crop]!;
  const available = await checkOnnxModelAvailable(crop);
  if (!available) return null;

  try {
    const session = await ort.InferenceSession.create(`modelo_${crop}.onnx`, {
      executionProviders: ['wasm'],
    });
    sessionCache[crop] = session;
    sessionSourceCache[crop] = 'public-onnx';
    return session;
  } catch {
    return null;
  }
}

// Valida exposição, reflexo, foco e presença real de folha antes de classificar
function checkImageQuality(stats: PreparedFieldPhoto['stats']): string | null {
  if (stats.meanLum < 26) {
    return 'Imagem muito escura. Fotografe com luz natural para evitar erro no diagnóstico.';
  }
  if (stats.meanLum > 240) {
    return 'Excesso de brilho ou reflexo solar. Faça sombra leve sobre a folha e repita.';
  }
  if (stats.blurScore < 5.2) {
    return 'Foto desfocada ou sem textura nítida. Aproxime a câmara a 20–30 cm e aguarde focar.';
  }
  const plantCoverage =
    stats.greenRatio + stats.chlorosisRatio + stats.necrosisRatio + stats.rustRatio;
  if (plantCoverage < 0.2) {
    return 'Nenhuma folha visível no centro do enquadramento. Aproxime a câmara e fotografe uma única folha.';
  }
  return null;
}

// Executa o diagnóstico completo: controlo de qualidade -> inferência ONNX -> fallback morfológico
export async function runFieldDiagnosis(
  imgEl: HTMLImageElement,
  crop: CropId
): Promise<DiagnosticResult> {
  const prep = prepararFotoCampo(imgEl);
  const classes = CLASSES_CONFIG.culturas[crop].classes;
  const qualityIssue = checkImageQuality(prep.stats);

  // Bloqueio preventivo: nunca classificar doença se a foto estiver desfocada, escura ou sem folha
  if (qualityIssue) {
    const ranked: RankedPrediction[] = classes
      .map((cls) => ({
        cls,
        prob: cls.id === 'unknown' ? 92.0 : Number((8.0 / Math.max(1, classes.length - 1)).toFixed(1)),
      }))
      .sort((a, b) => b.prob - a.prob);

    return {
      cultura: crop,
      top: ranked[0],
      ranked,
      usedOnnx: false,
      modelSource: sessionSourceCache[crop] ?? 'visual-screening',
      isUncertain: true,
      uncertaintyReason: qualityIssue,
      qualityIssue,
      preprocessedDataUrl: prep.preprocessedDataUrl,
      stats: {
        greenRatio: prep.stats.greenRatio,
        chlorosisRatio: prep.stats.chlorosisRatio,
        necrosisRatio: prep.stats.necrosisRatio,
        rustRatio: prep.stats.rustRatio,
        blurScore: prep.stats.blurScore,
        meanLum: prep.stats.meanLum,
      },
    };
  }

  // Tenta executar a rede neural convolucional (CNN) local via ONNX Runtime WASM
  const session = await getOrCreateSession(crop);
  let probs: number[] | null = null;
  let usedOnnx = false;

  if (session) {
    try {
      const inputName = session.inputNames[0];
      const tensor = new ort.Tensor('float32', prep.tensorData, prep.dims);
      const outputs = await session.run({[inputName]: tensor});
      const outputName = session.outputNames[0];
      const raw = Array.from(outputs[outputName].data as Float32Array);
      if (raw.length === classes.length && raw.every((v) => Number.isFinite(v))) {
        const alreadyProb =
          raw.every((v) => v >= 0 && v <= 1.001) &&
          Math.abs(raw.reduce((a, b) => a + b, 0) - 1) < 0.05;
        probs = alreadyProb ? raw : softmax(raw);
        usedOnnx = true;
      }
    } catch {
      probs = null;
    }
  }

  // Sem arquivo .onnx carregado: aplica pré-triagem visual baseada nos sintomas morfológicos
  if (!probs) {
    const {
      greenRatio,
      chlorosisRatio,
      necrosisRatio,
      rustRatio,
      darkLesionRatio,
      patchiness,
      streakScore,
    } = prep.stats;

    const healthyClear =
      greenRatio > 0.6 && chlorosisRatio < 0.08 && necrosisRatio < 0.06 && rustRatio < 0.04;

    probs = classes.map((cls) => {
      if (cls.id === 'unknown') {
        return 0.03;
      }
      if (cls.id === 'healthy') {
        return healthyClear ? 0.84 : Math.max(0.04, greenRatio * 0.22);
      }
      if (crop === 'mandioca') {
        if (cls.id === 'cmd') {
          // Mosaico: clorose espalhada em manchas sem necrose escura dominante
          return Math.max(0.05, chlorosisRatio * 2.2 + (1 - patchiness) * 0.14 - darkLesionRatio * 0.4);
        }
        if (cls.id === 'cbsd') {
          // Estriado castanho: clorose junto a nervuras + estrias acastanhadas
          return Math.max(0.05, chlorosisRatio * 1.45 + streakScore * 0.45 + necrosisRatio * 0.8);
        }
        if (cls.id === 'cbb') {
          // Bacteriose: manchas angulares escuras/aquosas e necrose avançada
          return Math.max(0.05, darkLesionRatio * 2.4 + necrosisRatio * 1.7 + patchiness * 0.22);
        }
        if (cls.id === 'cgm') {
          // Ácaro verde: pontilhado fino disperso (baixa densidade por bloco + clorose leve)
          return Math.max(0.05, chlorosisRatio * 1.15 + (1 - patchiness) * 0.24 + rustRatio * 0.7);
        }
      } else {
        if (cls.id === 'ferrugem_comum') {
          // Ferrugem: pústulas alaranjado-ferruginosas dispersas
          return Math.max(0.05, rustRatio * 2.9 + chlorosisRatio * 0.7);
        }
        if (cls.id === 'cercosporiose') {
          // Mancha cinzenta: lesões retangulares delimitadas pelas nervuras (streakScore alto)
          return Math.max(0.05, necrosisRatio * 1.85 + streakScore * 0.6 + patchiness * 0.18);
        }
        if (cls.id === 'queima_norte') {
          // Turcicum: manchas necróticas grandes e densas em forma de charuto
          return Math.max(0.05, darkLesionRatio * 2.0 + necrosisRatio * 1.55 + patchiness * 0.32);
        }
      }
      return 0.05;
    });

    const sum = probs.reduce((a, b) => a + b, 0) || 1;
    probs = probs.map((p) => p / sum);

    // Sem modelo CNN .onnx: limitar confiança máxima de doença para nunca simular certeza falsa
    if (!healthyClear) {
      const maxP = Math.max(...probs);
      if (maxP > 0.64) {
        const excess = maxP - 0.64;
        const maxIdx = probs.indexOf(maxP);
        probs = probs.map((p, idx) =>
          idx === maxIdx ? 0.64 : p + excess / Math.max(1, probs!.length - 1)
        );
      }
    }
  }

  const ranked: RankedPrediction[] = classes
    .map((cls, i) => ({
      cls,
      prob: Number(((probs![i] || 0) * 100).toFixed(1)),
    }))
    .sort((a, b) => b.prob - a.prob);

  const top1 = ranked[0];
  const top2 = ranked[1];
  const margin = top1.prob - (top2?.prob ?? 0);

  // FASE CORRETIVA: rejeição de fotos fora de escopo — o agricultor pode
  // fotografar um rosto, uma parede ou outra cultura; nessas fotos a classe
  // 'unknown' (treinada com fotos fora de escopo) deve ganhar. Sem este
  // portão, a app "aceitava qualquer imagem" e apresentava um diagnóstico.
  const probUnknown = ranked.find((r) => r.cls.id === 'unknown')?.prob ?? 0;
  const foraDeEscopo = top1.cls.id === 'unknown' || probUnknown >= 45;

  let isUncertain = false;
  let uncertaintyReason: string | undefined;

  if (foraDeEscopo) {
    isUncertain = true;
    uncertaintyReason =
      'Esta foto não parece uma folha da cultura selecionada. Aproxime-se, ilumine bem e fotografe uma única folha.';
  } else if (!usedOnnx && top1.cls.id !== 'healthy') {
    isUncertain = true;
    uncertaintyReason =
      'Análise feita pela forma da folha (modo simples). Para resultados mais precisos, confirme os sintomas no Chat ou com um técnico agrícola.';
  } else if (usedOnnx && (top1.prob < 60 || margin < 15)) {
    isUncertain = true;
    uncertaintyReason = `Margem estreita entre "${top1.cls.nome}" (${top1.prob.toFixed(1)}%) e "${top2?.cls.nome}" (${(top2?.prob ?? 0).toFixed(1)}%). Tire outra foto mais próxima da folha ou confirme no Chat.`;
  }

  return {
    cultura: crop,
    top: top1,
    ranked,
    usedOnnx,
    modelSource: usedOnnx ? (sessionSourceCache[crop] ?? 'public-onnx') : 'visual-screening',
    isUncertain,
    uncertaintyReason,
    foraDeEscopo,
    preprocessedDataUrl: prep.preprocessedDataUrl,
    stats: {
      greenRatio: prep.stats.greenRatio,
      chlorosisRatio: prep.stats.chlorosisRatio,
      necrosisRatio: prep.stats.necrosisRatio,
      rustRatio: prep.stats.rustRatio,
      blurScore: prep.stats.blurScore,
      meanLum: prep.stats.meanLum,
    },
  };
}
