// Modal "Sobre" (Fase 4) — substitui a antiga página de apresentação web (LandingView).
// Leve: só abre quando o utilizador toca no logótipo. Sem imagens grandes.
interface SobreModalProps {
  onClose: () => void;
}

export function SobreModal({onClose}: SobreModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="sobre-titulo"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[380px] max-h-[85vh] overflow-y-auto rounded-3xl apple-glass-elevated p-6 flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-full bg-[#00602A] text-white flex items-center justify-center shrink-0">
            <i className="bi bi-flower1 text-xl" aria-hidden="true"></i>
          </div>
          <div>
            <h2 id="sobre-titulo" className="font-headline text-lg font-bold text-[#181D18] dark:text-[#DFE4DB]">
              AgroDoença
            </h2>
            <p className="text-xs text-[#3F493F] dark:text-[#BECABC]">
              Versão 1.0 · Angola
            </p>
          </div>
        </div>

        <p className="text-sm text-[#181D18] dark:text-[#DFE4DB] leading-relaxed">
          Aplicação para diagnóstico de doenças da <strong>mandioca</strong> e do <strong>milho</strong>,
          feita para agricultores angolanos. A inteligência artificial funciona{' '}
          <strong>dentro do telemóvel</strong> — não precisa de internet para diagnosticar.
        </p>

        <div className="p-3 rounded-2xl apple-glass-well flex flex-col gap-2 text-xs text-[#181D18] dark:text-[#DFE4DB]">
          <p className="font-semibold flex items-center gap-1.5">
            <i className="bi bi-wifi-off text-[#00602A] dark:text-[#80DA91]" aria-hidden="true"></i>
            Funciona sem internet
          </p>
          <p className="text-[#3F493F] dark:text-[#BECABC] leading-relaxed">
            Diagnóstico por foto · Triagem de sintomas · Assistente agrícola · Guias e recomendações · Histórico guardado no telefone
          </p>
          <p className="font-semibold flex items-center gap-1.5 mt-1">
            <i className="bi bi-wifi text-[#00602A] dark:text-[#80DA91]" aria-hidden="true"></i>
            Precisa de internet
          </p>
          <p className="text-[#3F493F] dark:text-[#BECABC] leading-relaxed">
            Previsão do tempo · Mapa de satélite · Envio dos diagnósticos ao servidor central
          </p>
        </div>

        <p className="text-[11px] text-[#3F493F] dark:text-[#BECABC] leading-relaxed flex items-start gap-1.5">
          <i className="bi bi-info-circle shrink-0 mt-0.5" aria-hidden="true"></i>
          <span>
            Os resultados são uma <strong>ajuda automática</strong> — não substituem a confirmação de um
            extensionista ou técnico agrícola.
          </span>
        </p>

        <button
          type="button"
          onClick={onClose}
          className="w-full py-3 rounded-full bg-[#00602A] dark:bg-[#1B7A3C] text-white text-sm font-semibold min-h-[48px]"
        >
          Fechar
        </button>
      </div>
    </div>
  );
}
