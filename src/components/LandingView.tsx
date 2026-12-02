import {useMemo} from 'react';
import {drawLeafSampleDataUrl} from '../utils/visionEngine';

// Propriedades esperadas pela página de apresentação inicial
interface LandingViewProps {
  isDark: boolean;
  onToggleTheme: () => void;
  onOpenDashboard: () => void;
}

// Página de apresentação do AgroDoença com estética botânica e vidro translúcido
export function LandingView({isDark, onToggleTheme, onOpenDashboard}: LandingViewProps) {
  // Ilustração vetorial desenhada em Canvas apenas para o cartão visual da apresentação
  const sampleLeafUrl = useMemo(() => drawLeafSampleDataUrl('mandioca'), []);

  return (
    <div className="min-h-screen relative text-[#181D18] dark:text-[#DFE4DB] transition-colors">
      {/* Fundo difuso com iluminação botânica diurna e noturna */}
      <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none" aria-hidden="true">
        <div className="absolute -top-40 -left-24 w-96 h-96 rounded-full bg-[#C4E9C5]/60 dark:bg-[#1B7A3C]/25 blur-3xl" />
        <div className="absolute top-1/3 -right-24 w-96 h-96 rounded-full bg-[#D3E8FF]/60 dark:bg-[#003355]/35 blur-3xl" />
        <div className="absolute bottom-0 left-1/4 w-96 h-96 rounded-full bg-[#D8F5DF]/55 dark:bg-[#1B7A3C]/20 blur-3xl" />
      </div>

      {/* Cabeçalho compacto flutuante com alternador de tema e acesso direto ao painel */}
      <header className="sticky top-3 z-30 max-w-5xl mx-auto px-3 sm:px-6">
        <nav
          aria-label="Navegação principal"
          className="rounded-full apple-glass-elevated px-4 sm:px-5 py-2 flex items-center justify-between gap-3"
        >
          {/* Marca AgroDoença */}
          <button
            type="button"
            onClick={onOpenDashboard}
            className="flex items-center gap-2 text-left shrink-0"
          >
            <div className="w-8 h-8 rounded-full bg-[#00602A] dark:bg-[#1B7A3C] text-white flex items-center justify-center">
              <span className="material-symbols-outlined text-base" aria-hidden="true">
                eco
              </span>
            </div>
            <span className="font-headline text-lg font-bold text-[#181D18] dark:text-[#DFE4DB] whitespace-nowrap">
              AgroDoença
            </span>
          </button>

          {/* Ligações internas para secções (visível em ecrãs médios/grandes) */}
          <div className="hidden md:flex items-center gap-6 text-sm text-[#3F493F] dark:text-[#BECABC]">
            <a href="#funcionalidades" className="hover:text-[#181D18] dark:hover:text-white transition whitespace-nowrap">
              Funcionalidades
            </a>
            <a href="#culturas" className="hover:text-[#181D18] dark:hover:text-white transition whitespace-nowrap">
              Culturas
            </a>
          </div>

          {/* Botão de modo diurno/noturno e botão para abrir o painel de campo */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleTheme}
              title={isDark ? 'Mudar para modo diurno' : 'Mudar para modo noturno'}
              aria-label={isDark ? 'Mudar para modo diurno' : 'Mudar para modo noturno'}
              className="w-8 h-8 rounded-full apple-pill-btn flex items-center justify-center text-[#181D18] dark:text-[#DFE4DB] hover:opacity-90 transition shrink-0"
            >
              <span className="material-symbols-outlined text-base" aria-hidden="true">
                {isDark ? 'light_mode' : 'dark_mode'}
              </span>
            </button>
            <button
              type="button"
              onClick={onOpenDashboard}
              className="inline-flex items-center gap-1 px-4 py-1.5 rounded-full bg-[#00602A] dark:bg-[#1B7A3C] text-white shadow-sm hover:opacity-95 transition text-xs sm:text-sm font-semibold whitespace-nowrap"
            >
              <span>Abrir painel</span>
              <span className="material-symbols-outlined text-sm" aria-hidden="true">
                arrow_forward
              </span>
            </button>
          </div>
        </nav>
      </header>

      {/* Conteúdo principal da apresentação */}
      <main className="max-w-5xl mx-auto px-4 md:px-6">
        {/* Secção Hero com proposta de valor e pré-visualização visual */}
        <section className="py-12 md:py-20 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 flex flex-col gap-5">
            <h1 className="font-headline text-3xl md:text-5xl font-bold tracking-tight text-[#181D18] dark:text-[#DFE4DB] text-balance">
              Identifique doenças na folha em segundos, mesmo sem internet.
            </h1>

            <p className="text-base sm:text-lg text-[#3F493F] dark:text-[#BECABC] max-w-prose">
              Fotografe uma folha no campo para executar diagnóstico local com modelos ONNX, consultar o chat agronômico offline e acompanhar o risco climático da sua parcela.
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onOpenDashboard}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-[#00602A] dark:bg-[#1B7A3C] text-white shadow-lg shadow-[#00602A]/20 hover:opacity-95 transition text-sm font-semibold"
              >
                <span className="material-symbols-outlined text-lg" aria-hidden="true">
                  photo_camera
                </span>
                <span>Fazer diagnóstico agora</span>
              </button>
            </div>
          </div>

          {/* Cartão lateral com ilustração botânica local */}
          <div className="lg:col-span-5">
            <article className="p-5 rounded-3xl apple-glass flex flex-col gap-3">
              <span className="text-xs font-semibold text-[#3F493F] dark:text-[#BECABC]">
                Apoio fitossanitário em campo
              </span>
              <div className="rounded-2xl overflow-hidden border border-white/50 dark:border-white/10">
                <img
                  src={sampleLeafUrl}
                  alt="Ilustração de folha de mandioca"
                  className="w-full h-52 object-cover block"
                />
              </div>
              <div>
                <h2 className="font-headline text-lg font-semibold text-[#181D18] dark:text-[#DFE4DB]">
                  Pronto para campo em Mandioca e Milho
                </h2>
                <p className="text-sm text-[#3F493F] dark:text-[#BECABC] mt-1">
                  Sem criação de conta ou login. Abra o painel e carregue uma fotografia real da sua lavoura.
                </p>
              </div>
            </article>
          </div>
        </section>

        {/* Grelha de funcionalidades principais */}
        <section id="funcionalidades" className="py-10 grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            {
              icon: 'document_scanner',
              title: 'Visão Computacional Offline',
              desc: 'Inferência local via onnxruntime-web com recorte central 224×224 e ajuste de luz.',
            },
            {
              icon: 'forum',
              title: 'Chat Agronômico Local',
              desc: 'Base de sintomas e manejo para 7 culturas sem depender de conexão móvel.',
            },
            {
              icon: 'partly_cloudy_day',
              title: 'Clima & GPS da Parcela',
              desc: 'Previsão Open-Meteo quando online e calculadora manual de risco quando offline.',
            },
          ].map((feat) => (
            <article key={feat.title} className="p-6 rounded-3xl apple-glass flex flex-col gap-2">
              <div className="w-10 h-10 rounded-xl bg-[#D8F5DF] dark:bg-[#1B7A3C]/30 text-[#003916] dark:text-[#80DA91] flex items-center justify-center">
                <span className="material-symbols-outlined text-lg" aria-hidden="true">
                  {feat.icon}
                </span>
              </div>
              <h3 className="font-headline text-lg font-semibold text-[#181D18] dark:text-[#DFE4DB]">
                {feat.title}
              </h3>
              <p className="text-sm text-[#3F493F] dark:text-[#BECABC]">{feat.desc}</p>
            </article>
          ))}
        </section>

        {/* Culturas suportadas pelo diagnóstico visual */}
        <section id="culturas" className="py-10 grid grid-cols-1 md:grid-cols-2 gap-4">
          <article className="p-6 rounded-3xl apple-glass flex flex-col gap-3">
            <h3 className="font-headline text-xl font-bold text-[#181D18] dark:text-[#DFE4DB]">Mandioca</h3>
            <p className="text-sm text-[#3F493F] dark:text-[#BECABC]">
              Bacteriose (CBB), Estriado castanho (CBSD), Ácaro verde (CGM), Mosaico da mandioca (CMD) e Folha saudável.
            </p>
          </article>
          <article className="p-6 rounded-3xl apple-glass flex flex-col gap-3">
            <h3 className="font-headline text-xl font-bold text-[#181D18] dark:text-[#DFE4DB]">Milho</h3>
            <p className="text-sm text-[#3F493F] dark:text-[#BECABC]">
              Mancha cinzenta, Ferrugem comum, Queima do Norte (Turcicum) e Folha saudável.
            </p>
          </article>
        </section>
      </main>
    </div>
  );
}
