// Componente da Triagem Guiada (Sistema Especialista por questionário — Fase 1/2)
// Percorre as perguntas passo a passo, estima severidade (escala IITA 1–5)
// e devolve o resultado ao DashboardView para guardar no histórico.
import {useEffect, useMemo, useState} from 'react';
import {diagnosticarTriagem, ESCALA_SEVERIDADE_IITA, textoVozTriagem, type TriagemResposta, type TriagemResultado} from '../utils/screeningEngine';
import {falar, pararFala} from '../utils/tts';
import type {CropId} from '../types/agro';
import triagemData from '../data/triagem.json';

interface ScreeningQuizProps {
  crop: CropId;
  onClose: () => void;
  onConfirm: (resultado: TriagemResultado, severidade: number | null) => void;
}

// Carrega a configuração de triagem da cultura selecionada
function culturaTriagem(cropId: CropId) {
  const cultura = triagemData.find((c) => c.id === cropId);
  if (!cultura) throw new Error(`Triagem não configurada para: ${cropId}`);
  return cultura;
}

export function ScreeningQuiz({crop, onClose, onConfirm}: ScreeningQuizProps) {
  const cultura = useMemo(() => culturaTriagem(crop), [crop]);

  const [passo, setPasso] = useState(0);
  const [respostas, setRespostas] = useState<TriagemResposta[]>([]);
  const [severidade, setSeveridade] = useState<number | null>(null);
  const [aFalar, setAFalar] = useState(false);

  // Mudou a cultura (mandioca ↔ milho) → reinicia a triagem por completo:
  // as respostas da cultura antiga já não valem e podiam produzir um
  // resultado errado ou um resultado vindo "do nada" ao abrir.
  useEffect(() => {
    setPasso(0);
    setRespostas([]);
    setSeveridade(null);
    setAFalar(false);
    pararFala();
  }, [crop]);

  const terminou = passo >= cultura.perguntas.length;
  const resultado = useMemo(
    () => (terminou ? diagnosticarTriagem(crop, respostas) : null),
    [terminou, crop, respostas]
  );

  function responder(optionId: string) {
    setRespostas([...respostas, {questionId: cultura.perguntas[passo].id, optionId}]);
    setPasso(passo + 1);
  }

  function alternarVoz() {
    if (aFalar) {
      pararFala();
      setAFalar(false);
      return;
    }
    if (!resultado) return;
    // Fase 8: no fim da leitura o botão volta ao estado "Ouvir" automaticamente
    const ok = falar(textoVozTriagem(resultado, severidade), () => setAFalar(false));
    setAFalar(ok);
  }

  if (terminou && resultado) {
    return (
      <article className="p-5 sm:p-6 rounded-2xl apple-glass flex flex-col gap-3">
        <header className="flex items-center justify-between gap-2">
          <h2 className="font-headline text-lg font-semibold text-[#181D18] dark:text-[#DFE4DB]">
            Resultado da triagem guiada
          </h2>
          <button type="button" onClick={onClose} className="apple-pill-btn px-3 py-1 rounded-full text-xs font-semibold">
            Fechar
          </button>
        </header>

        {resultado.inconclusivo || !resultado.doenca ? (
          <p className="text-sm text-[#181D18] dark:text-[#DFE4DB]">
            🤔 Os sintomas não são conclusivos. Repita a triagem ou contacte o extensionista agrícola
            do seu município.
          </p>
        ) : (
          <>
            <div className="p-4 rounded-2xl apple-glass-well flex flex-col gap-1.5">
              <p className="text-sm font-bold text-[#00602A] dark:text-[#80DA91]">Doença identificada</p>
              <p className="text-base font-semibold text-[#181D18] dark:text-[#DFE4DB]">{resultado.doenca.nome}</p>
              <p className="text-xs text-[#3F493F] dark:text-[#BECABC]">
                Agente: {resultado.doenca.agente}
                {resultado.doenca.vetor ? ` · Transmissão: ${resultado.doenca.vetor}` : ''}
              </p>
              <p className="text-xs font-mono text-[#3F493F] dark:text-[#BECABC]">
                Compatibilidade com os sintomas: {(resultado.confianca * 100).toFixed(0)}%
              </p>
            </div>

            <label className="flex flex-col gap-1 text-xs font-semibold text-[#3F493F] dark:text-[#BECABC]">
              Severidade (escala 1–5 IITA)
              <select
                value={severidade ?? ''}
                onChange={(e) => setSeveridade(e.target.value ? Number(e.target.value) : null)}
                className="px-3 py-2 rounded-2xl apple-glass-well border-0 text-sm text-[#181D18] dark:text-[#DFE4DB] focus:outline-none focus:ring-2 focus:ring-[#00602A]/30"
              >
                <option value="">Escolher nível…</option>
                {Object.entries(ESCALA_SEVERIDADE_IITA).map(([nivel, desc]) => (
                  <option key={nivel} value={nivel}>
                    {nivel} — {desc}
                  </option>
                ))}
              </select>
            </label>

            <ul className="flex flex-col gap-1.5">
              {resultado.doenca.controlo.map((c) => (
                <li key={c} className="p-3 rounded-2xl apple-glass-well text-sm text-[#181D18] dark:text-[#DFE4DB] flex items-start gap-2">
                  <i className="bi bi-check-circle-fill text-[#00602A] dark:text-[#80DA91] text-base mt-0.5" aria-hidden="true"></i>
                  <span>{c}</span>
                </li>
              ))}
            </ul>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={alternarVoz}
                className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[48px] rounded-full apple-pill-btn text-xs font-semibold"
              >
                <i className={`bi ${aFalar ? 'bi-stop-circle-fill' : 'bi-volume-up-fill'} text-sm text-[#00602A] dark:text-[#80DA91]`} aria-hidden="true"></i>
                <span>{aFalar ? 'Parar leitura' : 'Ouvir recomendação'}</span>
              </button>
              <button
                type="button"
                onClick={() => onConfirm(resultado, severidade)}
                className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[48px] rounded-full bg-[#00602A] dark:bg-[#1B7A3C] text-white hover:opacity-95 transition text-xs font-semibold"
              >
                <i className="bi bi-bookmark-plus text-sm" aria-hidden="true"></i>
                <span>Guardar no histórico</span>
              </button>
            </div>
          </>
        )}
      </article>
    );
  }

  const pergunta = cultura.perguntas[passo];
  return (
    <article className="p-5 sm:p-6 rounded-2xl apple-glass flex flex-col gap-3">
      <header className="flex items-center justify-between gap-2">
        <h2 className="font-headline text-lg font-semibold text-[#181D18] dark:text-[#DFE4DB]">
          Triagem guiada · {cultura.nome}
        </h2>
        <button type="button" onClick={onClose} className="apple-pill-btn px-3 py-1 rounded-full text-xs font-semibold">
          Fechar
        </button>
      </header>

      <div className="w-full h-1.5 rounded-full bg-[#DFE4DB] dark:bg-[#313630] overflow-hidden">
        <div
          className="h-full rounded-full bg-[#00602A] dark:bg-[#80DA91] transition-all"
          style={{width: `${(passo / cultura.perguntas.length) * 100}%`}}
        />
      </div>
      <p className="text-xs font-semibold text-[#3F493F] dark:text-[#BECABC]">
        Pergunta {passo + 1} de {cultura.perguntas.length}
      </p>

      <p className="text-sm font-semibold text-[#181D18] dark:text-[#DFE4DB]">{pergunta.texto}</p>
      <div className="flex flex-col gap-2">
        {pergunta.opcoes.map((opcao) => (
          <button
            key={opcao.id}
            type="button"
            onClick={() => responder(opcao.id)}
            className="p-3.5 rounded-2xl apple-glass-well flex items-center gap-3 text-left hover:opacity-90 transition"
          >
            <span className="text-2xl" aria-hidden="true">{opcao.ilustracao}</span>
            <span className="text-sm font-semibold text-[#181D18] dark:text-[#DFE4DB]">{opcao.rotulo}</span>
          </button>
        ))}
      </div>

      {passo > 0 && (
        <button
          type="button"
          onClick={() => {
            setRespostas(respostas.slice(0, -1));
            setPasso(passo - 1);
          }}
          className="self-start text-xs font-semibold text-[#00602A] dark:text-[#80DA91] underline"
        >
          ← Pergunta anterior
        </button>
      )}
    </article>
  );
}
