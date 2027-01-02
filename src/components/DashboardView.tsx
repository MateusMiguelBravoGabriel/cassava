import {ChangeEvent, FormEvent, lazy, Suspense, useEffect, useMemo, useRef, useState} from 'react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { vibrar } from '../utils/touch';
import type {ClassesCampoConfig, CropId, DiagnosticResult, HistoryRecord} from '../types/agro';
import classesCampoData from '../../www/classes_campo.json';
import {getAgroBase, searchOfflineAgronomy} from '../utils/offlineChat';
// FASE 9 (desempenho): o motor de visão (onnxruntime-web, o módulo mais pesado
// do app) passa a ser carregado A PEDIDO — só quando o agricultor fotografa
// uma folha ou carrega um modelo. A app abre mais depressa no telemóvel.
type VisionModule = typeof import('../utils/visionEngine');
let visionPromessa: Promise<VisionModule> | null = null;
const carregarVision = (): Promise<VisionModule> => {
  if (!visionPromessa) visionPromessa = import('../utils/visionEngine');
  return visionPromessa;
};

// Devolve a peça (tile) do OpenStreetMap que cobre as coordenadas (zoom 12).
// Serve para testar se a internet consegue mesmo carregar o mapa.
const tileOsm = (lat: number, lon: number, z = 12): string => {
  const n = 2 ** z;
  const x = Math.floor(((lon + 180) / 360) * n);
  const latRad = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
  return `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
};

// Mosaico 3×3 de peças do OpenStreetMap centrado na parcela (zoom 13 ≈ 7 km)
// + posição exata do marcador dentro do mosaico. Usamos as peças diretamente
// (em vez do iframe do OSM) porque cada peça é controlada pela app: uma peça
// que falhe não deixa o mapa com o aspecto "partido".
const mosaicoOsm = (lat: number, lon: number, z = 13): {tiles: string[]; px: number; py: number} => {
  const n = 2 ** z;
  const xf = ((lon + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const yf = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  const x0 = Math.floor(xf) - 1;
  const y0 = Math.floor(yf) - 1;
  const tiles: string[] = [];
  for (let dy = 0; dy < 3; dy++) {
    for (let dx = 0; dx < 3; dx++) {
      const ty = Math.min(n - 1, Math.max(0, y0 + dy));
      const tx = (((x0 + dx) % n) + n) % n;
      tiles.push(`https://tile.openstreetmap.org/${z}/${tx}/${ty}.png`);
    }
  }
  return {tiles, px: ((xf - x0) / 3) * 100, py: ((yf - y0) / 3) * 100};
};
import {ScreeningQuiz} from './ScreeningQuiz';
import {SyncCard} from './SyncCard';
const EpidemiologyView = lazy(() => import('./EpidemiologyView').then((m) => ({default: m.EpidemiologyView})));
import {consultarChatRag, guiasComplementares} from '../utils/ragEngine';
import {definirVelocidadeFala, falar, falarRecomendacoes, pararFala, temSuporteVoz} from '../utils/tts';
import {obterLocalizacao, ErroGps} from '../utils/gps';
import {marcarSincronizados, syncPending} from '../utils/syncService';
import {
  carregarHistorico,
  guardarHistorico,
  exportarBackup,
  validarBackup,
  fundirBackup,
} from '../utils/armazenamento';
import type {TriagemResultado} from '../utils/screeningEngine';

// Abas principais de navegação do painel operacional
type TabView = 'inicio' | 'diagnostico' | 'triagem' | 'chat' | 'clima' | 'satelite' | 'epidemiologia' | 'historico' | 'definicoes';
// Configuração das classes por cultura (fichas de doenças do separador "Doenças")
const classesConfig = classesCampoData as unknown as ClassesCampoConfig;

// Filtros disponíveis no histórico local de diagnósticos
type HistoryFilter = 'todos' | 'mandioca' | 'milho' | 'alertas';

// Estrutura de uma mensagem no chat agronômico offline (design 2.2 — Fase E):
// respostas do bot com sinais em bullets, bloco "Dica:" destacado, fonte citada
// e nível de confiança — em vez de um único bloco de texto corrido.
interface ChatMessage {
  id: string;
  role: 'user' | 'bot';
  title?: string;
  body: string;
  bullets?: string[];
  dica?: string;
  fonte?: string;
  confianca?: 'alta' | 'media' | 'baixa';
}

// Estado da meteorologia em tempo real obtida via Open-Meteo
interface LiveWeatherState {
  status: 'idle' | 'loading' | 'live' | 'offline';
  tempC: number | null;
  humidityPct: number | null;
  windKmh: number | null;
  rainMm: number | null;
  days: Array<{
    dateLabel: string;
    tempMax: number;
    tempMin: number;
    rainMm: number;
    risk: 'Baixo' | 'Médio' | 'Alto';
  }>;
}

// Propriedades recebidas pelo painel principal
interface DashboardViewProps {
  isDark: boolean;
  onToggleTheme: () => void;
  onAbrirSobre: () => void;
  onNotify: (msg: string) => void;
}

// Atalhos rápidos para consultas frequentes no Chat Agronômico Offline
// Sugestões rápidas dentro da conversa (design 2.2) — só as culturas-alvo
const QUICK_CHAT_QUERIES = [
  {label: 'Mosaico na mandioca', query: 'mosaico mandioca folha amarela'},
  {label: 'Bacteriose (CBB)', query: 'bacteriose mandioca ponteiro murcho'},
  {label: 'Mancha cinzenta no milho', query: 'mancha cinzenta milho cercosporiose'},
  {label: 'Lagarta-do-cartucho', query: 'lagarta do cartucho milho'},
  {label: 'Prevenção do mosaico', query: 'cmd prevenção manivas sadias variedades resistentes'},
];

// Localidades predefinidas para consulta rápida de clima e parcela:
// TODAS as 21 províncias de Angola (divisão administrativa em vigor desde
// 2024 — antes eram 18), com as coordenadas da cidade-capital de cada uma.
// Servem de atalho quando o agricultor não quer usar o GPS nem pesquisar.
const PRESET_LOCATIONS = [
  {short: 'Bengo', full: 'Caxito, Bengo, Angola', lat: -8.578, lon: 13.664},
  {short: 'Benguela', full: 'Benguela, Angola', lat: -12.576, lon: 13.405},
  {short: 'Bié', full: 'Cuíto, Bié, Angola', lat: -12.383, lon: 16.933},
  {short: 'Cabinda', full: 'Cabinda, Angola', lat: -5.550, lon: 12.200},
  {short: 'Cuando', full: 'Menongue, Cuando, Angola', lat: -14.658, lon: 17.691},
  {short: 'Cubango', full: 'Dirico, Cubango, Angola', lat: -16.201, lon: 17.297},
  {short: 'Cuanza Norte', full: 'Ndalatando, Cuanza Norte, Angola', lat: -9.297, lon: 14.660},
  {short: 'Cuanza Sul', full: 'Sumbe, Cuanza Sul, Angola', lat: -11.206, lon: 13.847},
  {short: 'Cunene', full: 'Ondjiva, Cunene, Angola', lat: -17.067, lon: 15.733},
  {short: 'Huambo', full: 'Huambo, Angola', lat: -12.776, lon: 15.739},
  {short: 'Huíla', full: 'Lubango, Huíla, Angola', lat: -14.918, lon: 13.493},
  {short: 'Icolo e Bengo', full: 'Catete, Icolo e Bengo, Angola', lat: -9.303, lon: 13.686},
  {short: 'Luanda', full: 'Luanda, Angola', lat: -8.839, lon: 13.289},
  {short: 'Lunda Norte', full: 'Dundo, Lunda Norte, Angola', lat: -7.613, lon: 20.414},
  {short: 'Lunda Sul', full: 'Saurimo, Lunda Sul, Angola', lat: -9.660, lon: 20.391},
  {short: 'Malanje', full: 'Malanje, Angola', lat: -9.54, lon: 16.341},
  {short: 'Moxico', full: 'Luena, Moxico, Angola', lat: -11.783, lon: 19.912},
  {short: 'Moxico Leste', full: 'Luau, Moxico Leste, Angola', lat: -10.722, lon: 22.228},
  {short: 'Namibe', full: 'Namibe, Angola', lat: -15.196, lon: 12.152},
  {short: 'Uíge', full: 'Uíge, Angola', lat: -7.609, lon: 15.065},
  {short: 'Zaire', full: 'M’banza Congo, Zaire, Angola', lat: -6.268, lon: 14.242},
];

// Calcula o nível de risco fitossanitário com base em temperatura, humidade e chuva
function computePhytosanitaryRisk(tempC: number, humPct: number, rainMm: number) {
  let score = 0;
  if (humPct >= 78) score += 2;
  else if (humPct >= 62) score += 1;
  if (rainMm >= 10) score += 2;
  else if (rainMm >= 2) score += 1;
  if (tempC >= 22 && tempC <= 30) score += 1;

  if (score >= 4) return 'Alto' as const;
  if (score >= 2) return 'Médio' as const;
  return 'Baixo' as const;
}

// Devolve classes semânticas (modo diurno e noturno) para o tipo de ocorrência
// Data e hora legíveis: usa o timestamp ISO quando existe (hora garantida);
// registos antigos (Fases anteriores) podem ter só a data guardada em `data`.
function rotuloDataHora(item: HistoryRecord): string {
  if (item.timestamp) {
    const d = new Date(item.timestamp);
    if (!Number.isNaN(d.getTime())) {
      const data = d.toLocaleDateString('pt-PT', {day: '2-digit', month: 'short', year: 'numeric'});
      const hora = d.toLocaleTimeString('pt-PT', {hour: '2-digit', minute: '2-digit'});
      return `${data} · ${hora}`;
    }
  }
  return item.data;
}

function getTypeBadgeClass(tipo?: string) {
  if (tipo === 'Saudável') {
    return 'bg-[#D8F5DF] text-[#003916] dark:bg-[#1B7A3C]/35 dark:text-[#ABFFB7]';
  }
  if (tipo === 'Vírus') {
    return 'bg-[#FFDAD6] text-[#93000A] dark:bg-[#93000A]/45 dark:text-[#FFDAD6]';
  }
  return 'bg-[#FFECD6] text-[#4D2600] dark:bg-[#B25E00]/35 dark:text-[#FFECD6]';
}

// Painel principal operacional do AgroDoença (Diagnóstico, Chat, Clima e Parcela)
export function DashboardView({
  isDark,
  onToggleTheme,
  onAbrirSobre,
  onNotify,
}: DashboardViewProps) {
  // Estado da ligação de rede (offline-first)
  const isOnline = useOnlineStatus();

  // Secção ativa e cultura selecionada (Mandioca ou Milho)
  const [activeView, setActiveView] = useState<TabView>('inicio');
  // Itens de navegação: o Painel Epidemiológico é aberto a todos (app offline-first, sem login)
  // Fichas de prevenção da base local (separador "Prevenção" do design 2.2)
  const fichasPrevencao = useMemo(
    () =>
      getAgroBase().filter((item) => {
        const alvo = `${item.titulo} ${item.palavras_chave.join(' ')}`.toLowerCase();
        return ['preven', 'vetor', 'maniva', 'semente', 'nutri', 'rota', 'saneamento', 'controle', 'controlo'].some((k) =>
          alvo.includes(k),
        );
      }),
    [],
  );

  const navItems: Array<[TabView, string, string]> = [
    ['inicio', 'bi bi-house-door-fill', 'Início'],
    ['diagnostico', 'bi bi-camera-fill', 'Diagnóstico'],
    ['historico', 'bi bi-clock-history', 'Histórico'],
    ['chat', 'bi bi-journal-text', 'Conhecimento'],
    ['definicoes', 'bi bi-gear-fill', 'Definições'],
  ];
  const [crop, setCrop] = useState<CropId>('mandioca');
  // Separador da vista Conhecimento (design 2.2): perguntar ao bot · doenças · prevenção
  const [saberTab, setSaberTab] = useState<'perguntar' | 'doencas' | 'prevencao'>('perguntar');
  // Filtro por cultura nos separadores Doenças/Prevenção (bug corrigido: antes
  // misturava sempre as fichas de mandioca E milho na mesma lista)
  const [saberFiltro, setSaberFiltro] = useState<'mandioca' | 'milho' | 'todas'>('todas');
  // Altura EXATA da conversa em PIXELS, medida por JavaScript.
  // PORQUÊ: 100dvh/calc(100dvh-…) não são suportados por WebViews antigos
  // (Android 5-9) — ficavam ignorados e a conversa não ocupava a tela nem
  // mostrava o campo de escrita. window.innerHeight funciona em TODOS.
  // Recalcula quando o ecrã muda (teclado a abrir/fechar, rotação).
  const [alturaChatPx, setAlturaChatPx] = useState<number | null>(null);

  // Localização real (GPS, pesquisa ou seleção predefinida)
  const [locSearch, setLocSearch] = useState('');
  const [locName, setLocName] = useState('Malanje, Angola');
  const [coords, setCoords] = useState({lat: -9.54, lon: 16.341});
  const [aLocalizar, setALocalizar] = useState(false); // GPS em leitura (Fase 8)
  // Estado do mapa OpenStreetMap: só mostramos o mapa se 1 peça carregar de verdade
  const [mapaEstado, setMapaEstado] = useState<'a-testar' | 'ok' | 'indisponivel'>('a-testar');
  const mapaVivoRef = useRef(true);

  // Estado do diagnóstico visual (começa limpo, aguardando foto real da folha)
  const [leafImgSrc, setLeafImgSrc] = useState<string | null>(null);
  const [diagnosis, setDiagnosis] = useState<DiagnosticResult | null>(null);
  const [isInferring, setIsInferring] = useState(false);
  const [talhaoNote, setTalhaoNote] = useState('');

  // Histórico real — agora durável no IndexedDB (Fase 5), carregado de forma assíncrona
  const [history, setHistory] = useState<HistoryRecord[]>([]);
  const [historicoPronto, setHistoricoPronto] = useState(false);
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('todos');
  const [historySearch, setHistorySearch] = useState('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  // Chat Agronômico Offline
  const [chatInput, setChatInput] = useState('');
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'bot',
      // Mensagem de boas-vindas COMPACTA (bug da captura: ocupava meio ecrã)
      body: 'Olá! 👋 Pergunte sobre mandioca ou milho.',
      bullets: [
        'Escreva o sintoma: ex. "folhas amarelas com mosaico".',
        'Ou toque numa pergunta rápida abaixo.',
      ],
      dica: 'Funciona sem internet — conhecimento no telemóvel.',
      fonte: 'Base AgroDoença',
    },
  ]);
  // Id da mensagem do bot que está a ser lida em voz alta (para alternar ouvir/parar)
  const [mensagemFalada, setMensagemFalada] = useState<string | null>(null);
  // true enquanto a voz está a ler a recomendação do resultado do diagnóstico
  // (permite ao botão do resultado ALTERNAR: 1.º toque lê, 2.º toque para)
  const [aFalarResultado, setAFalarResultado] = useState(false);

  // Clima real via Open-Meteo (quando online) ou cálculo manual em campo (offline)
  const [weather, setWeather] = useState<LiveWeatherState>({
    status: 'idle',
    tempC: null,
    humidityPct: null,
    windKmh: null,
    rainMm: null,
    days: [],
  });
  const [manualClimate, setManualClimate] = useState<{
    temp: string;
    hum: string;
    rain: string;
  }>({temp: '', hum: '', rain: ''});
  const [manualResult, setManualResult] = useState<{
    temp: number;
    hum: number;
    rain: number;
    risk: 'Baixo' | 'Médio' | 'Alto';
  } | null>(null);

  // Texto ampliado (acessibilidade ao sol) — persistido localmente
  const [textoGrande, setTextoGrande] = useState(() => {
    try {
      return window.localStorage.getItem('agrodoenca_texto_grande') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('texto-grande', textoGrande);
    try {
      window.localStorage.setItem('agrodoenca_texto_grande', textoGrande ? '1' : '0');
    } catch {
      /* armazenamento indisponível — segue com o valor atual */
    }
  }, [textoGrande]);

  // Voz e Áudio (Fase F) — leitura por voz ativada/desativada, persistida
  const [vozAtiva, setVozAtiva] = useState(() => {
    try {
      return window.localStorage.getItem('agrodoenca_voz') !== '0'; // ativa por omissão
    } catch {
      return true;
    }
  });
  // Velocidade da fala: 0.65 (lenta) | 0.9 (normal) — persistida
  const [velocidadeVoz, setVelocidadeVoz] = useState<'lenta' | 'normal'>(() => {
    try {
      return window.localStorage.getItem('agrodoenca_velocidade_voz') === 'lenta' ? 'lenta' : 'normal';
    } catch {
      return 'normal';
    }
  });

  useEffect(() => {
    definirVelocidadeFala(velocidadeVoz === 'lenta' ? 0.65 : 0.9);
    try {
      window.localStorage.setItem('agrodoenca_velocidade_voz', velocidadeVoz);
    } catch {
      /* armazenamento indisponível */
    }
  }, [velocidadeVoz]);

  useEffect(() => {
    if (!vozAtiva) {
      // desligar a voz interrompe qualquer leitura em curso
      pararFala();
      setMensagemFalada(null);
    }
    try {
      window.localStorage.setItem('agrodoenca_voz', vozAtiva ? '1' : '0');
    } catch {
      /* armazenamento indisponível */
    }
  }, [vozAtiva]);

  // Ao fechar a aplicação, interrompe qualquer leitura por voz em curso
  // (sem isto a voz continuava a falar com o app fechado/minimizado).
  useEffect(() => () => pararFala(), []);

  // Altura exata da conversa (vista Saber) em PIXELS — à prova de WebViews
  // antigos que não suportam 100dvh. Mede: ecrã visível − barra inferior −
  // respiro do topo. Recalcula com o teclado aberto/fechado e na rotação.
  useEffect(() => {
    if (activeView !== 'chat') return;
    const nav = document.querySelector('.bottom-nav-nativa') as HTMLElement | null;
    const medir = () => {
      // No PC (≥768px) a barra inferior está escondida: usa a altura fixa do CSS
      if (window.innerWidth >= 768) {
        setAlturaChatPx(null);
        return;
      }
      const navH = nav?.offsetHeight || 76; // altura real da barra inferior
      setAlturaChatPx(Math.max(340, Math.round(window.innerHeight - navH - 12)));
    };
    medir();
    window.addEventListener('resize', medir);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', medir);
    return () => {
      window.removeEventListener('resize', medir);
      vv?.removeEventListener('resize', medir);
    };
  }, [activeView]);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const listaMensagensRef = useRef<HTMLDivElement | null>(null);
  const formChatRef = useRef<HTMLFormElement | null>(null);
  const inputBackupRef = useRef<HTMLInputElement | null>(null);
  const leafUrlRef = useRef<string | null>(null); // URL de blob da foto atual (libertado ao trocar/limpar)

  // Mantém a rolagem do chat sempre na mensagem mais recente
  useEffect(() => {
    // Rolagem da conversa por dentro do cartão (o conteúdo roda no contêiner,
    // não na página) — vai sempre para a mensagem mais recente
    listaMensagensRef.current?.scrollTo({top: listaMensagensRef.current.scrollHeight, behavior: 'smooth'});
  }, [chatMessages]);

  // Teclado Android: garante que o campo de pergunta e a última mensagem ficam
  // SEMPRE visíveis quando o teclado abre — funciona em qualquer WebView,
  // mesmo os antigos que não respeitam interactive-widget/dvh (bug reportado:
  // "não dava pra ver o que se escrevia e nem ver mensagem").
  useEffect(() => {
    const mostrarCampo = () => {
      formChatRef.current?.scrollIntoView({block: 'nearest'});
      const lista = listaMensagensRef.current;
      if (lista) lista.scrollTop = lista.scrollHeight;
    };
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    vv?.addEventListener('resize', mostrarCampo);
    return () => vv?.removeEventListener('resize', mostrarCampo);
  }, []);

  // Testa se a internet consegue mesmo carregar o mapa (1 peça do OpenStreetMap,
  // com timeout de 6 s). navigator.onLine sozinho engana — devolve "online" mesmo
  // sem internet real, e por isso o mapa aparecia partido quando offline.
  const testarLigacaoMapa = () => {
    setMapaEstado('a-testar');
    const img = new Image();
    let decidido = false;
    const decidir = (ok: boolean) => {
      if (decidido) return;
      decidido = true;
      window.clearTimeout(timer);
      if (mapaVivoRef.current) setMapaEstado(ok ? 'ok' : 'indisponivel');
    };
    const timer = window.setTimeout(() => {
      img.src = '';
      decidir(false);
    }, 6000);
    img.onload = () => decidir(true);
    img.onerror = () => decidir(false);
    img.src = tileOsm(coords.lat, coords.lon);
  };

  // Abre a vista Parcela → verifica a ligação ao mapa (e re-testa quando as coordenadas mudam)
  useEffect(() => {
    if (activeView !== 'satelite') return;
    mapaVivoRef.current = true;
    testarLigacaoMapa();
    return () => {
      mapaVivoRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeView, coords.lat, coords.lon]);

  // Consulta previsão real de 7 dias na API pública Open-Meteo
  const fetchLiveWeather = async (lat: number, lon: number) => {
    setWeather((prev) => ({...prev, status: 'loading'}));
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=auto`;
      const res = await fetch(url);
      if (!res.ok) throw new Error('Falha Open-Meteo');
      const data = await res.json();
      const cur = data.current || {};
      const daily = data.daily || {};
      const dates: string[] = daily.time || [];
      const tmax: number[] = daily.temperature_2m_max || [];
      const tmin: number[] = daily.temperature_2m_min || [];
      const psum: number[] = daily.precipitation_sum || [];

      const days = dates.slice(0, 7).map((iso, i) => {
        const dMax = Number(tmax[i] ?? 0);
        const dMin = Number(tmin[i] ?? 0);
        const dRain = Number(psum[i] ?? 0);
        const avgTemp = (dMax + dMin) / 2;
        const estHum = dRain > 2 ? 82 : Number(cur.relative_humidity_2m ?? 65);
        return {
          dateLabel: new Date(`${iso}T12:00:00`).toLocaleDateString('pt-PT', {
            weekday: 'short',
            day: '2-digit',
          }),
          tempMax: Math.round(dMax),
          tempMin: Math.round(dMin),
          rainMm: dRain,
          risk: computePhytosanitaryRisk(avgTemp, estHum, dRain),
        };
      });

      setWeather({
        status: 'live',
        tempC: cur.temperature_2m ?? null,
        humidityPct: cur.relative_humidity_2m ?? null,
        windKmh: cur.wind_speed_10m ?? null,
        rainMm: cur.precipitation ?? null,
        days,
      });
    } catch {
      setWeather({
        status: 'offline',
        tempC: null,
        humidityPct: null,
        windKmh: null,
        rainMm: null,
        days: [],
      });
    }
  };

  // Atualiza automaticamente o clima ao abrir a aba Clima estando online
  useEffect(() => {
    if (activeView === 'clima' && isOnline) {
      fetchLiveWeather(coords.lat, coords.lon);
    } else if (activeView === 'clima' && !isOnline) {
      setWeather((prev) => ({...prev, status: 'offline'}));
    }
  }, [activeView, coords.lat, coords.lon, isOnline]);

  // Executa o motor de diagnóstico assim que a imagem da folha carrega no DOM
  const handleImageLoaded = async () => {
    if (!imgRef.current) return;
    setIsInferring(true);
    try {
      const v = await carregarVision();
      const result = await v.runFieldDiagnosis(imgRef.current, crop);
      setDiagnosis(result);
    } finally {
      setIsInferring(false);
    }
  };

  // Troca a cultura ativa e reavalia a folha carregada se houver uma imagem presente
  const handleCropChange = (nextCrop: CropId) => {
    void vibrar();
    setCrop(nextCrop);
    if (imgRef.current && leafImgSrc) {
      setTimeout(() => handleImageLoaded(), 0);
    }
  };

  // Lê foto da câmara ou galeria para pré-visualização e inferência
  // FASE 6: liberta o URL do blob anterior — sem isto, cada foto ficava
  // retida na memória do WebView até a app fechar (fuga de memória).
  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    if (leafUrlRef.current) {
      URL.revokeObjectURL(leafUrlRef.current);
    }
    const url = URL.createObjectURL(file);
    leafUrlRef.current = url;
    setLeafImgSrc(url);
  };

  // Limpa a fotografia atual para permitir nova captura em campo
  const handleClearPhoto = () => {
    if (leafUrlRef.current) {
      URL.revokeObjectURL(leafUrlRef.current);
      leafUrlRef.current = null;
    }
    setLeafImgSrc(null);
    setDiagnosis(null);
    setTalhaoNote('');
  };

  // Persiste o histórico no IndexedDB (Fase 5) — robusto e sem limite de ~5 MB
  const persistHistory = (items: HistoryRecord[]) => {
    setHistory(items);
    void guardarHistorico(items);
  };

  // Background Sync (Fase 3): tenta enviar registos pendentes ao servidor central (sem login)
  const tentarSyncFundo = (items: HistoryRecord[]) => {
    if (!isOnline) return;
    syncPending(items)
      .then((ids) => {
        if (ids.length > 0) {
          persistHistory(marcarSincronizados(items, ids));
          onNotify(`✅ ${ids.length} diagnóstico(s) sincronizado(s).`);
        }
      })
      .catch(() => {
        // Sem internet ou servidor indisponível: os registos permanecem no dispositivo
      });
  };

  // Ao recuperar a ligação, envia automaticamente os registos não sincronizados
  useEffect(() => {
    if (isOnline) tentarSyncFundo(history);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOnline]);

  // Carrega o histórico do IndexedDB na abertura da app (com migração do localStorage antigo)
  useEffect(() => {
    let ativo = true;
    carregarHistorico()
      .then((itens) => {
        if (ativo && itens.length > 0) setHistory(itens);
      })
      .catch(() => {
        /* sem dados locais — histórico vazio */
      })
      .finally(() => {
        if (ativo) setHistoricoPronto(true);
      });
    return () => {
      ativo = false;
    };
  }, []);

  // Guarda o diagnóstico atual com miniatura, coordenadas GPS e nota opcional do talhão
  const handleSaveHistory = async () => {
    if (!diagnosis) return;
    const now = new Date();
    const datePart = now.toLocaleDateString('pt-PT', {day: '2-digit', month: '2-digit'});
    const timePart = now.toLocaleTimeString('pt-PT', {hour: '2-digit', minute: '2-digit'});
    let thumb = '';
    if (imgRef.current) {
      const v = await carregarVision();
      thumb = v.createLeafThumbnailDataUrl(imgRef.current);
    }
    const cleanNote = talhaoNote.trim();

    const item: HistoryRecord = {
      id: `h-${Date.now()}`,
      titulo: diagnosis.top.cls.nome,
      cultura: `${crop === 'mandioca' ? 'Mandioca' : 'Milho'} · ${locName.split(',')[0]}`,
      culturaId: crop,
      classeId: diagnosis.top.cls.id,
      tipo: diagnosis.top.cls.tipo,
      confianca: diagnosis.top.prob,
      data: `${datePart} · ${timePart}`,
      timestamp: now.toISOString(),
      talhao: cleanNote || undefined,
      coords: {...coords},
      origem: diagnosis.usedOnnx
        ? 'onnx-local'
        : diagnosis.qualityIssue
          ? 'bloqueio-qualidade'
          : 'triagem-visual',
      isUncertain: diagnosis.isUncertain,
      thumbnail: thumb || undefined,
      chatQuery: diagnosis.top.cls.chat_query || diagnosis.top.cls.nome,
      provincia: locName.split(',')[0],
      synced: false,
    };

    const next = [item, ...history].slice(0, 50);
    persistHistory(next);
    setTalhaoNote('');
    onNotify('Diagnóstico guardado no histórico local.');
    void tentarSyncFundo(next);
  };

  // Guarda o resultado da triagem guiada (questionário especialista) no histórico
  const handleGuardarTriagem = (resultado: TriagemResultado, severidade: number | null) => {
    const now = new Date();
    const datePart = now.toLocaleDateString('pt-PT', {day: '2-digit', month: '2-digit'});
    const timePart = now.toLocaleTimeString('pt-PT', {hour: '2-digit', minute: '2-digit'});

    const item: HistoryRecord = {
      id: `t-${Date.now()}`,
      titulo: resultado.doenca?.nome ?? 'Triagem inconclusiva',
      cultura: `${crop === 'mandioca' ? 'Mandioca' : 'Milho'} · ${locName.split(',')[0]}`,
      culturaId: crop,
      classeId: resultado.doenca?.classe_id,
      tipo: 'Triagem guiada',
      confianca: resultado.inconclusivo ? 0 : resultado.confianca,
      data: `${datePart} · ${timePart}`,
      timestamp: now.toISOString(),
      talhao: talhaoNote.trim() || undefined,
      coords: {...coords},
      provincia: locName.split(',')[0],
      origem: 'triagem-questionario',
      isUncertain: resultado.inconclusivo,
      severidade: severidade ?? undefined,
      chatQuery: resultado.doenca?.nome,
      synced: false,
    };

    const next = [item, ...history].slice(0, 50);
    persistHistory(next);
    setActiveView('inicio');
    setTalhaoNote('');
    onNotify('Triagem guardada no histórico local.');
    void tentarSyncFundo(next);
  };

  // Remove um registo específico do histórico local
  const handleDeleteHistoryItem = (id: string) => {
    const next = history.filter((item) => item.id !== id);
    persistHistory(next);
  };

  // Exige confirmação em dois cliques para limpar todo o histórico local
  const handleClearAllHistory = () => {
    if (!confirmClearAll) {
      setConfirmClearAll(true);
      setTimeout(() => setConfirmClearAll(false), 3500);
      return;
    }
    persistHistory([]);
    setConfirmClearAll(false);
    onNotify('Histórico local limpo.');
  };

  // Importa uma cópia de segurança (.json) e funde com o histórico atual (Fase 5)
  const handleImportarBackup = (evento: ChangeEvent<HTMLInputElement>) => {
    const ficheiro = evento.target.files?.[0];
    evento.target.value = ''; // permite importar o mesmo ficheiro duas vezes
    if (!ficheiro) return;
    const leitor = new FileReader();
    leitor.onload = () => {
      try {
        const dados = validarBackup(JSON.parse(String(leitor.result)));
        if (!dados) {
          onNotify('⚠️ Ficheiro inválido — isto não é uma cópia de segurança do AgroDoença.');
          return;
        }
        const fundido = fundirBackup(history, dados.historico);
        persistHistory(fundido);
        onNotify(`✅ Cópia restaurada — ${dados.historico.length} registo(s) processado(s).`);
      } catch {
        onNotify('⚠️ Não foi possível ler o ficheiro de cópia de segurança.');
      }
    };
    leitor.readAsText(ficheiro);
  };

  // Exporta os registos do histórico em formato CSV compatível com Excel (UTF-8 com BOM)
  const handleExportHistoryCsv = () => {
    if (history.length === 0) return;
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['Data/Hora', 'Cultura', 'Talhao/Nota', 'Diagnostico', 'Tipo', 'Confianca (%)', 'Origem', 'Latitude', 'Longitude'];
    const rows = history.map((h) => [
      h.data,
      h.cultura,
      h.talhao || '',
      h.titulo,
      h.tipo || '',
      h.confianca.toFixed(1),
      h.origem,
      h.coords?.lat ?? '',
      h.coords?.lon ?? '',
    ]);
    const csv = '\uFEFF' + [header, ...rows].map((r) => r.map(esc).join(';')).join('\n');
    const blob = new Blob([csv], {type: 'text/csv;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `agrodoenca_historico_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onNotify('CSV do histórico exportado.');
  };

  // Calcula indicadores resumidos do histórico guardado no dispositivo
  const historyStats = useMemo(() => {
    const total = history.length;
    const saudaveis = history.filter(
      (h) => h.classeId === 'healthy' || h.tipo === 'Saudável'
    ).length;
    const alertas = history.filter(
      (h) => h.classeId !== 'healthy' && h.tipo !== 'Saudável' && h.classeId !== 'unknown'
    ).length;
    return {total, saudaveis, alertas};
  }, [history]);

  // Filtra o histórico por aba (Todos, Mandioca, Milho, Alertas) e texto pesquisado
  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return history.filter((item) => {
      if (historyFilter === 'mandioca') {
        const isMandioca =
          item.culturaId === 'mandioca' || item.cultura.toLowerCase().includes('mandioca');
        if (!isMandioca) return false;
      } else if (historyFilter === 'milho') {
        const isMilho =
          item.culturaId === 'milho' || item.cultura.toLowerCase().includes('milho');
        if (!isMilho) return false;
      } else if (historyFilter === 'alertas') {
        const isAlert =
          item.classeId !== 'healthy' && item.tipo !== 'Saudável' && item.classeId !== 'unknown';
        if (!isAlert) return false;
      }
      if (!q) return true;
      return (
        item.titulo.toLowerCase().includes(q) ||
        item.cultura.toLowerCase().includes(q) ||
        (item.talhao || '').toLowerCase().includes(q)
      );
    });
  }, [history, historyFilter, historySearch]);

  // Executa pesquisa na base agronômica offline e acrescenta resposta no chat
  const runOfflineChatQuery = (queryText: string) => {
    const trimmed = queryText.trim();
    if (!trimmed) return;
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      body: trimmed,
    };
    // RAG: resposta composta com fontes a partir dos chunks de conhecimento especializado
    const rag = consultarChatRag(trimmed, crop);
    const matches = guiasComplementares(trimmed, crop);
    const botMsgs: ChatMessage[] =
      rag !== null
        ? (() => {
            // Resposta estruturada (Fase E): texto principal, sinais em bullets,
            // "Dica" de um guia real de manejo/prevenção e fonte citada.
            const paragrafos = rag.corpo.split('\n\n');
            const principal = paragrafos.filter((p) => !p.startsWith('▪')).join('\n\n');
            const bullets = paragrafos
              .filter((p) => p.startsWith('▪'))
              .map((p) => p.replace(/^▪\s*/, ''));
            // "Dica": usa um guia complementar de manejo/prevenção/controle da própria base
            const guiaDica = matches.find((m) =>
              /manejo|preven|controle|controlo|tratamento|controle biol/i.test(m.titulo),
            );
            return [
              {
                id: `b-${Date.now()}`,
                role: 'bot' as const,
                title: rag.titulo,
                body: principal,
                bullets: bullets.length > 0 ? bullets : undefined,
                dica: guiaDica?.resposta,
                fonte:
                  `Base de Conhecimento AgroDoença · ${rag.fontes.join(', ')}` +
                  (matches.length > 1
                    ? ` · Relacionados: ${matches
                        .slice(0, 3)
                        .map((m) => m.titulo)
                        .join(' · ')}`
                    : ''),
                confianca: rag.confianca,
              },
            ];
          })()
        : matches.length > 0
          ? matches.map((m, i) => ({
              id: `b-${Date.now()}-${i}`,
              role: 'bot' as const,
              title: `${m.titulo} (${m.culturas.join(', ')})`,
              body: m.resposta,
              fonte: 'Base de Conhecimento AgroDoença',
            }))
          : [
            {
              id: `b-${Date.now()}`,
              role: 'bot' as const,
              title: 'Nenhum sintoma exato encontrado',
              body: 'Tente mencionar a cultura (mandioca ou milho) e o sintoma observado (ex.: folha amarela, manchas escuras, murcha ou lagarta).',
            },
          ];

    setChatMessages((prev) => [...prev, userMsg, ...botMsgs]);
  };

  // Lê a resposta do bot em voz alta (TTS) ou para a leitura em curso
  const ouvirMensagem = (msg: ChatMessage) => {
    if (mensagemFalada === msg.id) {
      pararFala();
      setMensagemFalada(null);
      return;
    }
    const partes = [
      msg.title,
      msg.body,
      ...(msg.bullets ?? []),
      msg.dica ? `Dica: ${msg.dica}` : '',
    ].filter(Boolean);
    const ok = falar(partes.join('. '));
    setMensagemFalada(ok ? msg.id : null);
  };

  // Envia a pergunta escrita pelo utilizador no formulário do chat
  const handleChatSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    const q = chatInput;
    setChatInput('');
    runOfflineChatQuery(q);
  };

  // Calcula manualmente o risco fitossanitário em campo sem internet
  const handleManualClimateSubmit = (e: FormEvent) => {
    e.preventDefault();
    const t = parseFloat(manualClimate.temp);
    const h = parseFloat(manualClimate.hum);
    const r = parseFloat(manualClimate.rain || '0');
    if (Number.isNaN(t) || Number.isNaN(h)) {
      onNotify('Preencha temperatura e humidade observadas.');
      return;
    }
    setManualResult({
      temp: t,
      hum: Math.max(0, Math.min(100, h)),
      rain: Math.max(0, r),
      risk: computePhytosanitaryRisk(t, h, r),
    });
  };

  // Captura as coordenadas GPS atuais do dispositivo para associar aos registos e clima
  // FASE 8: usa o plugin NATIVO @capacitor/geolocation — o navigator.geolocation
  // da web não disparava o prompt de permissão dentro do WebView Android,
  // e por isso o GPS nunca marcava a localização no APK.
  const handleGpsClick = async () => {
    if (aLocalizar) return;
    setALocalizar(true);
    try {
      const pos = await obterLocalizacao();
      setCoords({lat: pos.lat, lon: pos.lon});
      setLocName('Posição GPS');
      onNotify(
        pos.precisaoMetros != null
          ? `📍 Localização atualizada (precisão ±${Math.round(pos.precisaoMetros)} m).`
          : '📍 Coordenadas GPS atualizadas.',
      );
    } catch (ex) {
      onNotify(ex instanceof ErroGps ? ex.message : 'Não foi possível obter o GPS agora.');
    } finally {
      setALocalizar(false);
    }
  };

  // Pesquisa cidade via Open-Meteo Geocoding quando online ou define o nome localmente quando offline
  const handleLocSearchSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const q = locSearch.trim();
    if (!q) return;
    if (isOnline) {
      try {
        const res = await fetch(
          `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=1&language=pt`
        );
        if (res.ok) {
          const geo = await res.json();
          const hit = geo.results?.[0];
          if (hit) {
            setLocName(`${hit.name}${hit.country ? `, ${hit.country}` : ''}`);
            setCoords({lat: Number(hit.latitude.toFixed(4)), lon: Number(hit.longitude.toFixed(4))});
            onNotify(`Localidade atualizada: ${hit.name}`);
            return;
          }
        }
      } catch {
        // Fallback offline define apenas o nome da localidade abaixo
      }
    }
    setLocName(q);
    onNotify(`Localidade definida: ${q}`);
  };

  const topCls = diagnosis?.top.cls;
  const topProb = diagnosis?.top.prob ?? 0;
  // Confiança apresentada em três níveis — não como probabilidade clínica calibrada
  const rotuloConfianca = topProb >= 80 ? 'Alta' : topProb >= 60 ? 'Média' : 'Baixa';

  // Saudação simples conforme a hora (5.6 — mensagem de boas-vindas)
  const saudacao = () => {
    const h = new Date().getHours();
    if (h < 12) return 'Bom dia!';
    if (h < 19) return 'Boa tarde!';
    return 'Boa noite!';
  };

  return (
    <div className={`min-h-screen relative overflow-x-clip text-[#181D18] dark:text-[#DFE4DB] transition-colors ${
      // Vista Saber (chat): no telemóvel a página NÃO rola (a conversa tem altura
      // exata em pixels, medida por JS) — sem a reserva de 120px da barra.
      // Nas outras vistas mantém-se a página normal com scroll.
      activeView === 'chat'
        ? 'overflow-hidden pb-0 md:overflow-visible md:pb-8'
        : 'pb-[120px] md:pb-8'
    }`}>
      <div className="max-w-[430px] md:max-w-5xl mx-auto px-4 pt-3 flex flex-col gap-4">
        {/* Barra superior removida (pedido): no telemóvel a app começa direta no conteúdo,
            como uma aplicação nativa. O PC mantém a navegação em pílulas no topo.
            Tema → Definições · Sobre → Definições · Cultura → Diagnóstico/Início/Triagem */}
        <header className="hidden md:flex md:sticky md:top-3 z-30 justify-center">
          <nav aria-label="Navegação principal" className="flex items-center">
              <div role="tablist" aria-label="Secções" className="inline-flex items-center gap-1 p-1 rounded-full apple-glass-well">
                {navItems.map(([id, icon, label]) => {
                  const active = activeView === id;
                  return (
                    <button
                      key={id}
                      role="tab"
                      type="button"
                      aria-selected={active}
                      onClick={() => setActiveView(id)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold transition whitespace-nowrap ${
                        active
                          ? 'bg-[#00602A] dark:bg-[#1B7A3C] text-white shadow-sm'
                          : 'text-[#3F493F] dark:text-[#BECABC] hover:text-[#181D18] dark:hover:text-white'
                      }`}
                    >
                      <i className={`bi ${icon} text-sm`} aria-hidden="true"></i>
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
          </nav>
        </header>

        {/* Main Content */}
        <main className="flex flex-col gap-5">
          {/* PANEL 1: DIAGNÓSTICO IA */}
          {activeView === 'diagnostico' && (
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Coluna Principal: Captura & Resultado */}
              <div className="lg:col-span-7 flex flex-col gap-5">
                <article className="p-5 sm:p-6 rounded-2xl apple-glass flex flex-col gap-4">
                  <header className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h1 className="font-headline text-xl sm:text-2xl font-bold text-[#181D18] dark:text-[#DFE4DB]">
                        Diagnóstico de {crop === 'mandioca' ? 'Mandioca' : 'Milho'}
                      </h1>
                      <p className="text-sm text-[#3F493F] dark:text-[#BECABC]">
                        Toque na câmara e fotografe uma folha — a análise corre no telemóvel, sem internet.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {/* Seletor de cultura (a barra superior foi removida — a escolha vive aqui) */}
                      <div role="group" aria-label="Cultura" className="flex items-center gap-1.5">
                        {(
                          [
                            ['mandioca', 'Mandioca', '🌿'],
                            ['milho', 'Milho', '🌽'],
                          ] as const
                        ).map(([cId, label, simbolo]) => {
                          const active = crop === cId;
                          return (
                            <button
                              key={cId}
                              type="button"
                              aria-pressed={active}
                              onClick={() => handleCropChange(cId)}
                              className={`px-3 py-1.5 min-h-[44px] rounded-full text-xs font-semibold transition inline-flex items-center gap-1 whitespace-nowrap ${
                                active
                                  ? 'bg-[#14532d] text-white shadow-sm'
                                  : 'bg-[#eef2ee] dark:bg-[#202820] text-[#3F493F] dark:text-[#BECABC] hover:bg-[#e2e8e0] dark:hover:bg-[#283228]'
                              }`}
                            >
                              <span aria-hidden="true">{simbolo}</span>
                              <span>{label}</span>
                            </button>
                          );
                        })}
                      </div>
                      <span
                        title={isOnline ? 'Com internet' : 'Sem internet — a funcionar offline'}
                        className="px-3 py-1 rounded-full apple-glass-well text-xs font-semibold text-[#3F493F] dark:text-[#BECABC]"
                      >
                        {isOnline ? 'Online' : 'Offline'}
                      </span>
                    </div>
                  </header>

                  {/* Área da Fotografia */}
                  {!leafImgSrc ? (
                    <div className="rounded-2xl apple-glass-well p-5 sm:p-8 flex flex-col items-center justify-center text-center gap-3 min-h-44">
                      <div className="w-12 h-12 rounded-2xl bg-[#D8F5DF] dark:bg-[#1B7A3C]/35 text-[#00602A] dark:text-[#80DA91] flex items-center justify-center">
                        <i className="bi bi-camera-fill text-2xl" aria-hidden="true"></i>
                      </div>
                      <div className="max-w-sm">
                        <p className="font-headline text-lg font-semibold text-[#181D18] dark:text-[#DFE4DB]">
                          Fotografe uma folha no campo
                        </p>
                        <p className="text-sm text-[#3F493F] dark:text-[#BECABC] mt-1">
                          Aproxime a câmara a 20–30 cm de uma única folha com luz natural.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-center gap-2.5">
                        <label
                          htmlFor="leaf-camera-react"
                          className="cursor-pointer inline-flex items-center justify-center gap-1.5 px-5 py-2.5 min-h-[48px] rounded-full bg-[#00602A] dark:bg-[#1B7A3C] text-white shadow-md shadow-[#00602A]/20 hover:opacity-95 transition text-sm font-semibold"
                        >
                          <i className="bi bi-camera text-base" aria-hidden="true"></i>
                          <span>Tirar foto</span>
                          <input
                            id="leaf-camera-react"
                            type="file"
                            accept="image/*"
                            capture="environment"
                            onChange={handleFileUpload}
                            className="sr-only"
                          />
                        </label>
                        <label
                          htmlFor="leaf-upload-react"
                          className="cursor-pointer inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full apple-pill-btn text-[#181D18] dark:text-[#DFE4DB] hover:opacity-90 transition text-sm font-semibold"
                        >
                          <i className="bi bi-images text-base text-[#00602A] dark:text-[#80DA91]" aria-hidden="true"></i>
                          <span>Galeria</span>
                          <input
                            id="leaf-upload-react"
                            type="file"
                            accept="image/*"
                            onChange={handleFileUpload}
                            className="sr-only"
                          />
                        </label>
                      </div>
                    </div>
                  ) : (
                    <>
                      {/* Pré-visualização da folha selecionada com alternância para recorte 224x224 */}
                      <div className="relative rounded-2xl overflow-hidden border border-white/60 dark:border-white/10 bg-[#F0F5EC] dark:bg-[#181D18]">
                        <img
                          ref={imgRef}
                          src={leafImgSrc}
                          onLoad={handleImageLoaded}
                          alt="Folha selecionada para análise"
                          className="w-full h-64 sm:h-80 object-cover block"
                        />
                        <div className="absolute top-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2">
                          <span className="px-3 py-1 rounded-full bg-white dark:bg-[#181D18] text-xs font-semibold text-[#181D18] dark:text-[#DFE4DB]">
                            {isInferring
                              ? 'A analisar...'
                              : diagnosis?.foraDeEscopo
                                ? 'Foto não reconhecida'
                                : diagnosis?.qualityIssue
                                  ? 'Foto com problemas'
                                  : ''}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={handleClearPhoto}
                              className="px-3 py-1 rounded-full bg-[#2D322C] text-white text-xs font-semibold"
                            >
                              Nova foto
                            </button>
                          </div>
                        </div>
                      </div>

                      {diagnosis?.foraDeEscopo && (
                        <div className="p-5 rounded-2xl apple-glass-well flex flex-col gap-3 items-start">
                          <div className="flex items-center gap-2.5">
                            <i className="bi bi-camera-off text-2xl text-[#B25E00]" aria-hidden="true"></i>
                            <h2 className="font-headline text-lg font-bold text-[#181D18] dark:text-[#DFE4DB]">
                              Esta foto não parece uma folha de {crop === 'mandioca' ? 'mandioca' : 'milho'}
                            </h2>
                          </div>
                          <p className="text-sm text-[#3F493F] dark:text-[#BECABC]">
                            Para um diagnóstico correto: fotografe <strong>uma única folha</strong>, a 20–30 cm,
                            com <strong>luz natural</strong> e a folha a ocupar quase toda a imagem. Evite fotos de
                            pessoas, objetos ou plantas de outra cultura.
                          </p>
                          <button
                            type="button"
                            onClick={handleClearPhoto}
                            className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[48px] rounded-full bg-[#00602A] dark:bg-[#1B7A3C] text-white text-xs font-semibold hover:opacity-95 transition"
                          >
                            <i className="bi bi-camera-fill text-sm" aria-hidden="true"></i>
                            <span>Tirar nova foto</span>
                          </button>
                        </div>
                      )}

                      {diagnosis && topCls && !diagnosis.foraDeEscopo && (
                        <div className="flex flex-col gap-4 pt-1">
                          {/* Resultado da análise — cartão herói verde compacto (design 2.2) */}
                          <div className="p-4 sm:p-5 rounded-2xl bg-[#14532d] dark:bg-[#0c3a1e] text-white flex flex-col gap-2.5 shadow-md shadow-[#14532d]/25">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-[11px] font-semibold uppercase tracking-widest text-[#ABFFB7]/90">
                                Resultado para {crop === 'mandioca' ? 'mandioca' : 'milho'}
                              </p>
                              <i
                                className={`bi ${topCls.id === 'healthy' ? 'bi-check-circle-fill' : 'bi-exclamation-triangle-fill'} text-xl text-[#80DA91]`}
                                aria-hidden="true"
                              ></i>
                            </div>
                            <div className="flex items-center gap-2 flex-wrap">
                              <h2 className="font-headline text-xl sm:text-2xl font-bold text-white">
                                {topCls.nome}
                              </h2>
                              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-white/15 text-[#D8F5DF]">
                                {topCls.tipo}
                              </span>
                            </div>
                            <div>
                              <div className="flex items-center justify-between text-xs font-semibold text-[#D8F5DF]">
                                <span>Confiança: {rotuloConfianca.toLowerCase()}</span>
                                <span className="text-[#ABFFB7]/80">
                                  {rotuloConfianca === 'Alta' ? 'sinais claros' : rotuloConfianca === 'Média' ? 'confirme no campo' : 'tire outra foto'}
                                </span>
                              </div>
                              <div className="w-full h-2 rounded-full bg-white/20 overflow-hidden mt-1.5">
                                <div
                                  className="h-full rounded-full bg-[#80DA91] transition-all"
                                  style={{width: `${Math.min(100, Math.max(4, topProb))}%`}}
                                />
                              </div>
                            </div>
                          </div>

                          {diagnosis.isUncertain && diagnosis.uncertaintyReason && (
                            <div className="p-3.5 rounded-2xl bg-[#FFECD6]/80 dark:bg-[#B25E00]/20 border border-[#D9822B]/30 text-[#4D2600] dark:text-[#FFECD6] flex items-start gap-2.5 text-xs sm:text-sm">
                              <i className="bi bi-exclamation-triangle-fill text-base shrink-0 mt-0.5" aria-hidden="true"></i>
                              <span>{diagnosis.uncertaintyReason}</span>
                            </div>
                          )}

                          {topProb < 60 && !diagnosis.isUncertain && (
                            <div className="p-3.5 rounded-2xl bg-[#FFECD6]/80 dark:bg-[#B25E00]/20 border border-[#D9822B]/30 text-[#4D2600] dark:text-[#FFECD6] flex items-start gap-2.5 text-xs sm:text-sm">
                              <i className="bi bi-exclamation-triangle-fill text-base shrink-0 mt-0.5" aria-hidden="true"></i>
                              <span>
                                <strong>Confiança baixa.</strong> O modelo não tem certeza — tire outra foto
                                com boa luz e a folha bem visível, ou use a triagem guiada.
                              </span>
                            </div>
                          )}

                          {/* Sintomas característicos — painel que abre ao toque (tela compacta) */}
                          <details className="p-4 rounded-2xl border border-[#e7ece5] dark:border-[#2a332a] flex flex-col gap-2 group">
                            <summary className="flex items-center gap-2 cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden">
                              <i className="bi bi-clipboard2-pulse text-[#00602A] dark:text-[#80DA91]" aria-hidden="true"></i>
                              <h3 className="font-headline text-sm font-bold text-[#181D18] dark:text-[#DFE4DB]">
                                Sintomas característicos
                              </h3>
                              <i className="bi bi-chevron-down ml-auto text-[#6F7A6E] transition group-open:rotate-180" aria-hidden="true"></i>
                            </summary>
                            <p className="text-sm text-[#3F493F] dark:text-[#BECABC] leading-relaxed">
                              {topCls.id === 'healthy'
                                ? 'A folha analisada não mostra sinais das doenças monitorizadas nesta cultura. Continue a vigiar a plantação regularmente.'
                                : topCls.descricao}
                            </p>
                            {topCls.nome_cientifico && topCls.id !== 'healthy' && (
                              <p className="text-[11px] text-[#6F7A6E] dark:text-[#899487] italic">
                                Nome científico: {topCls.nome_cientifico}
                              </p>
                            )}
                          </details>

                          {/* Possibilidades analisadas — painel que abre ao toque (tela compacta) */}
                          <details className="p-4 rounded-2xl apple-glass-well flex flex-col gap-2.5 group">
                            <summary className="flex items-center gap-2 cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden">
                              <p className="text-xs font-semibold text-[#3F493F] dark:text-[#BECABC]">
                                Possibilidades analisadas pelo modelo:
                              </p>
                              <i className="bi bi-chevron-down ml-auto text-[#6F7A6E] transition group-open:rotate-180" aria-hidden="true"></i>
                            </summary>
                            {diagnosis.ranked.slice(0, 3).map((item, idx) => (
                              <div key={item.cls.id}>
                                <div className="flex justify-between text-xs sm:text-sm text-[#181D18] dark:text-[#DFE4DB] mb-1">
                                  <span className={idx === 0 ? 'font-semibold' : 'text-[#3F493F] dark:text-[#BECABC]'}>
                                    {item.cls.nome}
                                  </span>
                                  {idx === 0 && (
                                    <span className="text-[11px] font-semibold text-[#00602A] dark:text-[#80DA91]">
                                      mais provável
                                    </span>
                                  )}
                                </div>
                                <div className="w-full h-1.5 rounded-full bg-[#DFE4DB] dark:bg-[#313630] overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${
                                      idx === 0 ? 'bg-[#00602A] dark:bg-[#80DA91]' : 'bg-[#6F7A6E] dark:bg-[#899487]'
                                    }`}
                                    style={{
                                      width: `${
                                        idx === 0 ? 100 : Math.max(8, Math.round((item.prob / (topProb || 1)) * 100))
                                      }%`,
                                    }}
                                  />
                                </div>
                              </div>
                            ))}
                          </details>

                          {/* Quando procurar assistência técnica — painel que abre ao toque (tela compacta) */}
                          <details className="p-4 rounded-2xl bg-[#D3E8FF]/70 dark:bg-[#003355]/40 border border-[#7FB3DC]/30 flex flex-col gap-2 group">
                            <summary className="flex items-center gap-2.5 cursor-pointer list-none select-none [&::-webkit-details-marker]:hidden">
                              <i className="bi bi-person-badge text-lg text-[#003355] dark:text-[#D3E8FF] shrink-0" aria-hidden="true"></i>
                              <p className="font-semibold text-xs sm:text-sm text-[#003355] dark:text-[#D3E8FF]">Quando procurar ajuda técnica</p>
                              <i className="bi bi-chevron-down ml-auto text-[#003355]/70 dark:text-[#D3E8FF]/70 transition group-open:rotate-180" aria-hidden="true"></i>
                            </summary>
                            <div className="text-xs sm:text-sm text-[#003355] dark:text-[#D3E8FF] flex flex-col gap-1">
                              <p>
                                Se os sintomas avançarem, aparecerem em muitas plantas, ou se a dúvida continuar após
                                tirar outra foto, contacte o extensionista mais próximo e leve fotos e folhas de exemplo.
                              </p>
                              <p className="opacity-80">Ajuda automática no telemóvel — confirme sempre com um extensionista ou técnico agrícola.</p>
                            </div>
                          </details>

                          <footer className="flex flex-col gap-2.5 pt-2 border-t border-[#BECABC]/30 dark:border-[#3F493F]/60">
                            <input
                              type="text"
                              value={talhaoNote}
                              onChange={(e) => setTalhaoNote(e.target.value)}
                              maxLength={60}
                              placeholder="Talhão ou nota para o histórico (opcional)..."
                              aria-label="Talhão ou nota opcional"
                              className="w-full px-4 py-2 rounded-full apple-glass-well border-0 text-xs sm:text-sm text-[#181D18] dark:text-[#DFE4DB] placeholder:text-[#3F493F] dark:placeholder:text-[#899487] focus:outline-none focus:ring-2 focus:ring-[#00602A]/30"
                            />
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              {temSuporteVoz() && vozAtiva && (
                                <button
                                  type="button"
                                  // Alterna: 1.º toque começa a ler, 2.º toque PARA.
                                  // Antes tocava de novo e recomeçava a leitura do início
                                  // (a voz nunca parava — bug reportado na auditoria).
                                  onClick={() => {
                                    if (aFalarResultado) {
                                      pararFala();
                                      setAFalarResultado(false);
                                      return;
                                    }
                                    const ok = falarRecomendacoes(topCls.nome, topCls.tipo, topCls.recomendacoes);
                                    setAFalarResultado(ok);
                                  }}
                                  title={aFalarResultado ? 'Parar leitura' : 'Ouvir recomendação por voz'}
                                  aria-label={aFalarResultado ? 'Parar leitura da recomendação' : 'Ouvir recomendação por voz'}
                                  className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[48px] rounded-full apple-pill-btn text-[#181D18] dark:text-[#DFE4DB] text-xs font-semibold hover:opacity-90 transition"
                                >
                                  <i className={`bi ${aFalarResultado ? 'bi-stop-circle-fill' : 'bi-volume-up-fill'} text-sm text-[#00602A] dark:text-[#80DA91]`} aria-hidden="true"></i>
                                  <span>{aFalarResultado ? 'Parar leitura' : 'Ouvir recomendação'}</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveView('chat');
                                  runOfflineChatQuery(topCls.chat_query || topCls.nome);
                                }}
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full apple-pill-btn text-[#181D18] dark:text-[#DFE4DB] text-xs font-semibold hover:opacity-90 transition"
                              >
                                <i className="bi bi-chat-dots-fill text-sm text-[#00602A] dark:text-[#80DA91]" aria-hidden="true"></i>
                                <span>Ver tratamento no Saber</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setActiveView('triagem')}
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full apple-pill-btn text-[#181D18] dark:text-[#DFE4DB] text-xs font-semibold hover:opacity-90 transition"
                              >
                                <i className="bi bi-ui-checks text-sm text-[#00602A] dark:text-[#80DA91]" aria-hidden="true"></i>
                                <span>Fazer triagem</span>
                              </button>
                              <button
                                type="button"
                                onClick={handleSaveHistory}
                                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#00602A] dark:bg-[#1B7A3C] text-white hover:opacity-95 transition text-xs font-semibold"
                              >
                                <i className="bi bi-bookmark-plus text-sm" aria-hidden="true"></i>
                                <span>Guardar no histórico</span>
                              </button>
                            </div>
                          </footer>
                        </div>
                      )}
                    </>
                  )}
                </article>

              </div>

              {/* Coluna Secundária: Recomendações + Histórico Local Refinado */}
              <div className="lg:col-span-5 flex flex-col gap-5">
                {diagnosis && topCls && !diagnosis.foraDeEscopo && (
                  <article className="p-5 sm:p-6 rounded-2xl apple-glass flex flex-col gap-3">
                    <h2 className="font-headline text-lg font-semibold text-[#181D18] dark:text-[#DFE4DB]">
                      Ações recomendadas (48h)
                    </h2>
                    <ul className="flex flex-col gap-2">
                      {topCls.recomendacoes.map((rec) => (
                        <li
                          key={rec}
                          className="p-3.5 rounded-2xl apple-glass-well flex items-start gap-2"
                        >
                          <i className="bi bi-check-circle-fill text-[#00602A] dark:text-[#80DA91] text-lg mt-0.5" aria-hidden="true"></i>
                          <span className="text-sm text-[#181D18] dark:text-[#DFE4DB]">{rec}</span>
                        </li>
                      ))}
                    </ul>
                  </article>
                )}
              </div>
            </section>
          )}

          {/* PAINEL 0: INÍCIO — saudação, ação principal, culturas e últimos diagnósticos */}
          {activeView === 'inicio' && (
            <section className="flex flex-col gap-5 anim-entrada">
              <article className="p-5 sm:p-6 rounded-2xl apple-glass flex flex-col gap-4">
                <div>
                  <p className="text-sm font-semibold text-[#3F493F] dark:text-[#BECABC]">
                    {saudacao()}
                  </p>
                  <h1 className="font-headline text-2xl sm:text-3xl font-bold text-[#181D18] dark:text-[#DFE4DB] mt-0.5">
                    O que quer fazer hoje?
                  </h1>
                </div>
                <span
                  className={`self-start px-3 py-1 rounded-full text-xs font-semibold ${
                    isOnline
                      ? 'bg-[#D3E8FF] text-[#003355] dark:bg-[#003355] dark:text-[#D3E8FF]'
                      : 'bg-[#D8F5DF] text-[#003916] dark:bg-[#1B7A3C]/35 dark:text-[#ABFFB7]'
                  }`}
                >
                  {isOnline ? 'Com internet' : 'A funcionar offline'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    vibrar();
                    setActiveView('diagnostico');
                  }}
                  className="inline-flex items-center justify-center gap-2 px-6 py-4 min-h-[56px] rounded-2xl bg-[#00602A] dark:bg-[#1B7A3C] text-white text-base font-bold shadow-md shadow-[#00602A]/20 hover:opacity-95 transition"
                >
                  <i className="bi bi-camera-fill text-xl" aria-hidden="true"></i>
                  <span>Fotografar folha e diagnosticar</span>
                </button>
                <p className="text-xs text-[#3F493F] dark:text-[#BECABC]">
                  A análise corre no próprio telemóvel — funciona sem internet. Confirme sempre com um extensionista ou técnico agrícola.
                </p>
              </article>

              <div className="grid grid-cols-2 gap-3">
                {(
                  [
                    ['mandioca', 'Mandioca', '🌿'],
                    ['milho', 'Milho', '🌽'],
                  ] as const
                ).map(([cId, label, simbolo]) => (
                  <button
                    key={cId}
                    type="button"
                    onClick={() => {
                      handleCropChange(cId);
                      setActiveView('diagnostico');
                    }}
                    className="p-4 rounded-2xl apple-glass flex flex-col items-start gap-2 text-left hover:opacity-95 transition"
                  >
                    <span className="text-2xl leading-none" role="img" aria-label={label}>{simbolo}</span>
                    <span className="font-headline text-sm font-bold text-[#181D18] dark:text-[#DFE4DB]">
                      Diagnosticar {label}
                    </span>
                  </button>
                ))}
              </div>

              <article className="p-5 sm:p-6 rounded-2xl apple-glass flex flex-col gap-3">
                <header className="flex items-center justify-between gap-2">
                  <h2 className="font-headline text-lg font-semibold text-[#181D18] dark:text-[#DFE4DB]">
                    Últimos diagnósticos
                  </h2>
                  {history.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveView('historico')}
                      className="text-xs font-semibold text-[#00602A] dark:text-[#80DA91] hover:opacity-90"
                    >
                      Ver tudo
                    </button>
                  )}
                </header>
                {history.length === 0 ? (
                  <p className="text-sm text-[#3F493F] dark:text-[#BECABC]">
                    Ainda não há diagnósticos. Fotografe uma folha para começar.
                  </p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {history.slice(0, 3).map((item) => (
                      <li key={item.id} className="p-3.5 rounded-2xl apple-glass-well flex items-center gap-3">
                        <i className="bi bi-clipboard2-pulse text-lg text-[#00602A] dark:text-[#80DA91]" aria-hidden="true"></i>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-[#181D18] dark:text-[#DFE4DB] truncate">
                            {item.titulo}
                          </p>
                          <p className="text-[11px] text-[#3F493F] dark:text-[#BECABC]">
                            {item.cultura} · {item.data}
                          </p>
                        </div>
                        <span className="font-mono text-xs font-semibold text-[#00602A] dark:text-[#80DA91] tabular-nums">
                          {item.confianca.toFixed(0)}%
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </article>

              <button
                type="button"
                onClick={() => setActiveView('chat')}
                className="p-5 rounded-2xl apple-glass flex items-center gap-4 text-left hover:opacity-95 transition"
              >
                <div className="w-12 h-12 rounded-2xl bg-[#D8F5DF] dark:bg-[#1B7A3C]/35 text-[#00602A] dark:text-[#80DA91] flex items-center justify-center shrink-0">
                  <i className="bi bi-journal-text text-2xl" aria-hidden="true"></i>
                </div>
                <div>
                  <p className="font-headline text-base font-bold text-[#181D18] dark:text-[#DFE4DB]">Conhecimento agronómico</p>
                  <p className="text-sm text-[#3F493F] dark:text-[#BECABC]">
                    Doenças, prevenção e tratamento — consulta local, sem internet.
                  </p>
                </div>
                <i className="bi bi-chevron-right ml-auto text-[#6F7A6E]" aria-hidden="true"></i>
              </button>

              {/* Ferramentas de campo (design 2.2) */}
              <div>
                <h2 className="font-headline text-base font-bold text-[#181D18] dark:text-[#DFE4DB] px-1 pb-2">
                  Ferramentas de campo
                </h2>
                <div className="grid grid-cols-2 gap-3">
                  {(
                    [
                      ['triagem', 'bi bi-ui-checks', 'Triagem guiada', 'Perguntas simples, sem foto'],
                      ['clima', 'bi bi-cloud-sun-fill', 'Clima', 'Previsão e risco'],
                      ['satelite', 'bi bi-geo-alt-fill', 'Parcela e GPS', 'Localizar a machamba'],
                      ['epidemiologia', 'bi bi-bar-chart-fill', 'Painel', 'Mapa de casos (técnico)'],
                    ] as const
                  ).map(([id, icon, titulo, desc]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setActiveView(id)}
                      className="p-4 rounded-2xl apple-glass flex flex-col items-start gap-1.5 text-left hover:opacity-95 transition"
                    >
                      <i className={`bi ${icon} text-xl text-[#00602A] dark:text-[#80DA91]`} aria-hidden="true"></i>
                      <span className="font-headline text-sm font-bold text-[#181D18] dark:text-[#DFE4DB]">{titulo}</span>
                      <span className="text-[11px] text-[#3F493F] dark:text-[#BECABC]">{desc}</span>
                    </button>
                  ))}
                </div>
              </div>
            </section>
          )}

          {/* PAINEL 1.5: TRIAGEM GUIADA (sem foto) */}
          {activeView === 'triagem' && (
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start anim-entrada">
              <div className="lg:col-span-7 flex flex-col gap-5">
                <article className="p-5 sm:p-6 rounded-2xl apple-glass flex flex-col gap-4">
                  <header>
                    <h1 className="font-headline text-xl sm:text-2xl font-bold text-[#181D18] dark:text-[#DFE4DB]">
                      Triagem guiada
                    </h1>
                    <p className="text-sm text-[#3F493F] dark:text-[#BECABC]">
                      Responda a perguntas simples sobre os sintomas — não precisa de foto nem de internet.
                    </p>
                  </header>
                  <div role="group" aria-label="Cultura" className="flex items-center gap-2">
                    {(
                      [
                        ['mandioca', 'Mandioca'],
                        ['milho', 'Milho'],
                      ] as const
                    ).map(([cId, label]) => {
                      const active = crop === cId;
                      return (
                        <button
                          key={cId}
                          type="button"
                          aria-pressed={active}
                          onClick={() => handleCropChange(cId)}
                          className={`px-4 py-2 rounded-full text-sm font-semibold transition whitespace-nowrap ${
                            active
                              ? 'bg-[#14532d] text-white shadow-sm'
                              : 'bg-[#eef2ee] dark:bg-[#202820] text-[#3F493F] dark:text-[#BECABC] hover:bg-[#e2e8e0] dark:hover:bg-[#283228]'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                  <ScreeningQuiz
                    crop={crop}
                    onClose={() => setActiveView('diagnostico')}
                    onConfirm={handleGuardarTriagem}
                  />
                </article>
              </div>
            </section>
          )}

          {/* PAINEL 3.5: HISTÓRICO E SINCRONIZAÇÃO */}
          {activeView === 'historico' && (
            <section className="flex flex-col gap-5 anim-entrada">
              <div className="w-full max-w-2xl flex flex-col gap-5">
                <article className="p-5 sm:p-6 rounded-2xl apple-glass flex flex-col gap-3.5">
                  <header className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <i className="bi bi-clock-history text-[#00602A] dark:text-[#80DA91]" aria-hidden="true"></i>
                      <h2 className="font-headline text-lg font-semibold text-[#181D18] dark:text-[#DFE4DB]">
                        Histórico local
                      </h2>
                    </div>
                    {history.length > 0 && (
                      <div className="flex items-center gap-1.5">
                        {/* Cópia de segurança (Fase 5) */}
                        <button
                          type="button"
                          onClick={() => {
                            vibrar();
                            exportarBackup(history);
                            onNotify('💾 Cópia de segurança criada (ficheiro .json).');
                          }}
                          title="Guardar cópia de segurança do histórico (ficheiro .json)"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full apple-pill-btn text-[11px] font-semibold text-[#00602A] dark:text-[#80DA91]"
                        >
                          <i className="bi bi-box-arrow-up text-xs" aria-hidden="true"></i>
                          <span className="hidden sm:inline">Cópia</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => inputBackupRef.current?.click()}
                          title="Restaurar uma cópia de segurança (.json)"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full apple-pill-btn text-[11px] font-semibold text-[#00602A] dark:text-[#80DA91]"
                        >
                          <i className="bi bi-box-arrow-in-down text-xs" aria-hidden="true"></i>
                          <span className="hidden sm:inline">Restaurar</span>
                        </button>
                        <input
                          ref={inputBackupRef}
                          type="file"
                          accept="application/json,.json"
                          className="hidden"
                          onChange={handleImportarBackup}
                        />
                        <button
                          type="button"
                          onClick={handleExportHistoryCsv}
                          title="Exportar histórico em CSV"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full apple-pill-btn text-[11px] font-semibold text-[#00602A] dark:text-[#80DA91]"
                        >
                          <i className="bi bi-table text-xs" aria-hidden="true"></i>
                          <span>CSV</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleClearAllHistory}
                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition ${
                            confirmClearAll
                              ? 'bg-[#BA1A1A] text-white'
                              : 'apple-pill-btn text-[#3F493F] dark:text-[#BECABC]'
                          }`}
                        >
                          {confirmClearAll ? 'Confirmar' : 'Limpar'}
                        </button>
                      </div>
                    )}
                  </header>

                  {history.length === 0 ? (
                    <p className="text-sm text-[#3F493F] dark:text-[#BECABC] p-4 rounded-2xl apple-glass-well">
                      Ainda não há diagnósticos guardados neste dispositivo. Analise uma folha e toque em Guardar no histórico.
                    </p>
                  ) : (
                    <>
                      {/* Resumo real dos registos */}
                      <div className="grid grid-cols-3 gap-2">
                        <div className="px-3 py-2 rounded-2xl apple-glass-well text-center">
                          <span className="text-[11px] text-[#3F493F] dark:text-[#BECABC] block">Total</span>
                          <span className="font-headline text-base font-bold text-[#181D18] dark:text-[#DFE4DB] tabular-nums">
                            {historyStats.total}
                          </span>
                        </div>
                        <div className="px-3 py-2 rounded-2xl apple-glass-well text-center">
                          <span className="text-[11px] text-[#3F493F] dark:text-[#BECABC] block">Saudáveis</span>
                          <span className="font-headline text-base font-bold text-[#00602A] dark:text-[#80DA91] tabular-nums">
                            {historyStats.saudaveis}
                          </span>
                        </div>
                        <div className="px-3 py-2 rounded-2xl apple-glass-well text-center">
                          <span className="text-[11px] text-[#3F493F] dark:text-[#BECABC] block">Alertas</span>
                          <span className="font-headline text-base font-bold text-[#B25E00] dark:text-[#FFECD6] tabular-nums">
                            {historyStats.alertas}
                          </span>
                        </div>
                      </div>

                      {/* Filtros + Busca rápida */}
                      <div className="flex flex-col gap-2">
                        <div role="group" aria-label="Filtrar histórico" className="flex gap-1 p-1 rounded-full apple-glass-well">
                          {(
                            [
                              ['todos', 'Todos', '▦'],
                              ['mandioca', 'Mandioca', '🌿'],
                              ['milho', 'Milho', '🌽'],
                              ['alertas', 'Alertas', '⚠'],
                            ] as const
                          ).map(([fid, label, icone]) => {
                            const active = historyFilter === fid;
                            return (
                              <button
                                key={fid}
                                type="button"
                                aria-pressed={active}
                                onClick={() => {
                                  vibrar();
                                  setHistoryFilter(fid);
                                }}
                                className={`flex-1 min-h-[44px] px-1 rounded-full text-[11px] font-semibold transition inline-flex items-center justify-center gap-1 whitespace-nowrap ${
                                  active
                                    ? 'bg-[#00602A] dark:bg-[#1B7A3C] text-white shadow-sm'
                                    : 'text-[#3F493F] dark:text-[#BECABC] hover:text-[#181D18] dark:hover:text-white'
                                }`}
                              >
                                <span className={`hidden min-[380px]:inline text-[13px] leading-none ${active ? '' : 'opacity-70'}`} aria-hidden="true">{icone}</span>
                                <span>{label}</span>
                              </button>
                            );
                          })}
                        </div>

                        {history.length >= 3 && (
                          <input
                            type="search"
                            value={historySearch}
                            onChange={(e) => setHistorySearch(e.target.value)}
                            placeholder="Filtrar por doença, talhão ou cidade..."
                            aria-label="Filtrar histórico"
                            className="w-full px-3.5 py-1.5 rounded-full apple-glass-well border-0 text-xs text-[#181D18] dark:text-[#DFE4DB] placeholder:text-[#3F493F] dark:placeholder:text-[#899487] focus:outline-none focus:ring-2 focus:ring-[#00602A]/30"
                          />
                        )}
                      </div>

                      {/* Lista refinada */}
                      {filteredHistory.length === 0 ? (
                        <p className="text-xs text-[#3F493F] dark:text-[#BECABC] p-3 rounded-2xl apple-glass-well text-center">
                          Nenhum registo corresponde a este filtro.
                        </p>
                      ) : (
                        <ul className="flex flex-col gap-2 max-h-96 overflow-y-auto pr-0.5">
                          {filteredHistory.map((item) => (
                            <li
                              key={item.id}
                              className="p-2.5 rounded-2xl apple-glass-well flex items-center justify-between gap-2.5"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                {item.thumbnail ? (
                                  <img
                                    src={item.thumbnail}
                                    alt={item.titulo}
                                    className="w-11 h-11 rounded-xl object-cover shrink-0 border border-white/50 dark:border-white/10"
                                  />
                                ) : (
                                  <div className="w-11 h-11 rounded-xl bg-[#D8F5DF] dark:bg-[#1B7A3C]/30 text-[#00602A] dark:text-[#80DA91] flex items-center justify-center shrink-0">
                                    <i className="bi bi-flower1 text-lg" aria-hidden="true"></i>
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <p className="text-xs sm:text-sm font-semibold text-[#181D18] dark:text-[#DFE4DB] truncate max-w-[11rem]">
                                      {item.titulo}
                                    </p>
                                    {item.tipo && (
                                      <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold ${getTypeBadgeClass(item.tipo)}`}>
                                        {item.tipo}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-[11px] text-[#3F493F] dark:text-[#BECABC] truncate">
                                    {item.talhao ? `${item.talhao} · ` : ''}
                                    {item.cultura}
                                  </p>
                                  <p className="text-[11px] text-[#3F493F] dark:text-[#BECABC] truncate flex items-center gap-1">
                                    <i className="bi bi-clock text-[10px] opacity-70" aria-hidden="true"></i>
                                    {rotuloDataHora(item)}
                                  </p>
                                </div>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                <span className="font-mono text-xs font-semibold text-[#00602A] dark:text-[#80DA91] tabular-nums mr-0.5">
                                  {item.confianca.toFixed(0)}%
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setActiveView('chat');
                                    runOfflineChatQuery(item.chatQuery || item.titulo);
                                  }}
                                  title="Consultar tratamento no Chat"
                                  aria-label="Consultar no chat"
                                  className="w-7 h-7 rounded-full hover:bg-white/60 dark:hover:bg-white/10 flex items-center justify-center text-[#00602A] dark:text-[#80DA91]"
                                >
                                  <i className="bi bi-chat-dots-fill text-sm" aria-hidden="true"></i>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteHistoryItem(item.id)}
                                  aria-label="Remover registo"
                                  className="w-7 h-7 rounded-full hover:bg-white/60 dark:hover:bg-white/10 flex items-center justify-center text-[#6F7A6E] dark:text-[#899487]"
                                >
                                  <i className="bi bi-x-lg text-sm" aria-hidden="true"></i>
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                </article>

              </div>
            </section>
          )}

          {/* PAINEL 5.5: DEFINIÇÕES — tema, leitura, armazenamento e sincronização */}
          {activeView === 'definicoes' && (
            <section className="flex flex-col gap-5 anim-entrada">
              <div className="w-full max-w-2xl flex flex-col gap-5">
                <article className="rounded-2xl apple-glass overflow-hidden divide-y divide-[#e7ece5] dark:divide-[#2a332a]">
                  <div className="px-5 py-4">
                    <h2 className="font-headline text-lg font-bold text-[#181D18] dark:text-[#DFE4DB]">Definições</h2>
                    <p className="text-xs text-[#3F493F] dark:text-[#BECABC]">
                      Ajuste a aplicação ao seu uso no campo.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onToggleTheme}
                    className="w-full flex items-center gap-4 px-5 py-4 text-left hover:bg-[#F0F5EC] dark:hover:bg-[#1c231c] transition"
                  >
                    <i className={`bi ${isDark ? 'bi-sun-fill' : 'bi-moon-stars-fill'} text-xl text-[#00602A] dark:text-[#80DA91]`} aria-hidden="true"></i>
                    <span className="min-w-0">
                      <span className="block font-headline text-sm font-bold text-[#181D18] dark:text-[#DFE4DB]">
                        {isDark ? 'Modo diurno' : 'Modo noturno'}
                      </span>
                      <span className="block text-xs text-[#3F493F] dark:text-[#BECABC]">Toque para mudar o tema</span>
                    </span>
                    <i className="bi bi-chevron-right ml-auto text-[#6F7A6E]" aria-hidden="true"></i>
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={textoGrande}
                    onClick={() => setTextoGrande((v) => !v)}
                    className="w-full flex items-center gap-4 px-5 py-4 text-left hover:bg-[#F0F5EC] dark:hover:bg-[#1c231c] transition"
                  >
                    <i className="bi bi-type text-xl text-[#00602A] dark:text-[#80DA91]" aria-hidden="true"></i>
                    <span className="min-w-0">
                      <span className="block font-headline text-sm font-bold text-[#181D18] dark:text-[#DFE4DB]">Texto ampliado</span>
                      <span className="block text-xs text-[#3F493F] dark:text-[#BECABC]">Letras maiores — mais fácil de ler ao sol</span>
                    </span>
                    <span
                      className={`ml-auto px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                        textoGrande
                          ? 'bg-[#D8F5DF] text-[#003916] dark:bg-[#1B7A3C]/35 dark:text-[#ABFFB7]'
                          : 'apple-glass-well text-[#3F493F] dark:text-[#BECABC]'
                      }`}
                    >
                      {textoGrande ? 'Ativado' : 'Desativado'}
                    </span>
                  </button>

                  {/* Voz e Áudio (design 2.2 / Fase F) — leitura por voz e velocidade */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={vozAtiva}
                    onClick={() => setVozAtiva((v) => !v)}
                    className="w-full flex items-center gap-4 px-5 py-4 text-left hover:bg-[#F0F5EC] dark:hover:bg-[#1c231c] transition"
                  >
                    <i className="bi bi-volume-up-fill text-xl text-[#00602A] dark:text-[#80DA91]" aria-hidden="true"></i>
                    <span className="min-w-0">
                      <span className="block font-headline text-sm font-bold text-[#181D18] dark:text-[#DFE4DB]">Leitura por voz</span>
                      <span className="block text-xs text-[#3F493F] dark:text-[#BECABC]">
                        {vozAtiva ? 'Botões 🔊 ativos nos resultados e no Conhecimento' : 'Sem leitura por voz na aplicação'}
                      </span>
                    </span>
                    <span
                      className={`ml-auto px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                        vozAtiva
                          ? 'bg-[#D8F5DF] text-[#003916] dark:bg-[#1B7A3C]/35 dark:text-[#ABFFB7]'
                          : 'apple-glass-well text-[#3F493F] dark:text-[#BECABC]'
                      }`}
                    >
                      {vozAtiva ? 'Ativado' : 'Desativado'}
                    </span>
                  </button>
                  {vozAtiva && (
                    <div className="w-full flex items-center gap-4 px-5 py-4">
                      <i className="bi bi-speedometer text-xl text-[#00602A] dark:text-[#80DA91]" aria-hidden="true"></i>
                      <span className="min-w-0">
                        <span className="block font-headline text-sm font-bold text-[#181D18] dark:text-[#DFE4DB]">Velocidade da voz</span>
                        <span className="block text-xs text-[#3F493F] dark:text-[#BECABC]">Lenta é mais fácil de seguir no campo</span>
                      </span>
                      <span role="group" aria-label="Velocidade da voz" className="ml-auto flex gap-1 p-1 rounded-full apple-glass-well shrink-0">
                        {(
                          [
                            ['normal', 'Normal'],
                            ['lenta', 'Lenta'],
                          ] as const
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            aria-pressed={velocidadeVoz === id}
                            onClick={() => setVelocidadeVoz(id)}
                            className={`px-3 py-1.5 min-h-[40px] rounded-full text-xs font-semibold transition ${
                              velocidadeVoz === id
                                ? 'bg-[#00602A] dark:bg-[#1B7A3C] text-white shadow-sm'
                                : 'text-[#3F493F] dark:text-[#BECABC]'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </span>
                    </div>
                  )}
                  <div className="w-full flex items-center gap-4 px-5 py-4">
                    <i className="bi bi-translate text-xl text-[#00602A] dark:text-[#80DA91]" aria-hidden="true"></i>
                    <span className="min-w-0">
                      <span className="block font-headline text-sm font-bold text-[#181D18] dark:text-[#DFE4DB]">Idioma</span>
                      <span className="block text-xs text-[#3F493F] dark:text-[#BECABC]">Português (Angola) — novos idiomas em versões futuras</span>
                    </span>
                  </div>
                </article>

                <article className="p-5 rounded-2xl apple-glass flex flex-col gap-3">
                  <h3 className="font-headline text-base font-bold text-[#181D18] dark:text-[#DFE4DB]">Armazenamento</h3>
                  <p className="text-sm text-[#3F493F] dark:text-[#BECABC]">
                    {history.length === 0
                      ? 'Ainda não há diagnósticos guardados neste telemóvel.'
                      : `${history.length} diagnóstico${history.length > 1 ? 's' : ''} guardado${history.length > 1 ? 's' : ''} neste telemóvel (funciona sem internet).`}
                  </p>
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        vibrar();
                        exportarBackup(history);
                        onNotify('💾 Cópia de segurança criada (ficheiro .json).');
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[48px] rounded-full apple-pill-btn text-[#181D18] dark:text-[#DFE4DB] text-xs font-semibold hover:opacity-90 transition"
                    >
                      <i className="bi bi-box-arrow-up text-sm text-[#00602A] dark:text-[#80DA91]" aria-hidden="true"></i>
                      <span>Cópia de segurança</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => inputBackupRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[48px] rounded-full apple-pill-btn text-[#181D18] dark:text-[#DFE4DB] text-xs font-semibold hover:opacity-90 transition"
                    >
                      <i className="bi bi-box-arrow-in-down text-sm text-[#00602A] dark:text-[#80DA91]" aria-hidden="true"></i>
                      <span>Restaurar</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleExportHistoryCsv}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[48px] rounded-full apple-pill-btn text-[#181D18] dark:text-[#DFE4DB] text-xs font-semibold hover:opacity-90 transition"
                    >
                      <i className="bi bi-table text-sm text-[#00602A] dark:text-[#80DA91]" aria-hidden="true"></i>
                      <span>Exportar CSV</span>
                    </button>
                  </div>
                </article>

                <SyncCard
                  history={history}
                  persistHistory={persistHistory}
                  onNotify={onNotify}
                  isOnline={isOnline}
                />

                <button
                  type="button"
                  onClick={onAbrirSobre}
                  className="rounded-2xl apple-glass w-full flex items-center gap-4 px-5 py-4 text-left hover:opacity-95 transition"
                >
                  <i className="bi bi-info-circle-fill text-xl text-[#00602A] dark:text-[#80DA91]" aria-hidden="true"></i>
                  <span className="min-w-0">
                    <span className="block font-headline text-sm font-bold text-[#181D18] dark:text-[#DFE4DB]">Sobre a AgroDoença</span>
                    <span className="block text-xs text-[#3F493F] dark:text-[#BECABC]">Como funciona, offline e avisos</span>
                  </span>
                  <i className="bi bi-chevron-right ml-auto text-[#6F7A6E]" aria-hidden="true"></i>
                </button>
              </div>
            </section>
          )}

          {/* PAINEL 2: CHAT AGRONÔMICO 100% OFFLINE (7 CULTURAS)
              Ecrã cheio no telemóvel: -mx-4 anula o padding lateral do wrapper
              (a conversa ocupa a tela toda, sem "cartão limitado"); no PC
              centra-se com largura máxima de leitura. */}
          {activeView === 'chat' && (
            <section className="flex flex-col w-full max-w-none sm:max-w-2xl -mx-4 sm:mx-auto">
              {/* Conversa local com aspeto de aplicação de mensagens GENÉRICA:
                  cabeçalho verde com avatar + estado, mensagens sobre fundo
                  claro (papel de parede da conversa) e campo de escrita fixo
                  em baixo. Sem cartões dentro de cartões. */}
              <div
                style={alturaChatPx != null ? {height: `${alturaChatPx}px`} : undefined}
                className="flex flex-col rounded-none sm:rounded-2xl overflow-hidden border-0 sm:border sm:border-[#BECABC]/40 dark:sm:border-[#3F493F]/70 chat-altura"
              >
                {/* Cabeçalho da conversa (barra verde, como nas apps de chat) */}
                <header className="flex items-center gap-2 px-3 py-2 bg-[#00602A] dark:bg-[#123E20] text-white shrink-0">
                  <span className="w-8 h-8 rounded-full bg-white/15 flex items-center justify-center shrink-0" aria-hidden="true">
                    <i className="bi bi-robot"></i>
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="font-headline text-[13px] sm:text-base font-bold leading-tight">
                      Assistente AgroDoença
                    </h2>
                    {/* Sem truncate: em ecrãs estreitos o estado quebra linha em
                        vez de ficar cortado horizontalmente */}
                    <p className="text-[11px] text-white/85 leading-snug break-words">
                      <i className={`bi ${isOnline ? 'bi-wifi' : 'bi-cloud-slash-fill'} text-[10px] mr-0.5`} aria-hidden="true"></i>
                      {isOnline
                        ? 'Com internet · também funciona sem'
                        : 'Sem internet · respostas no telemóvel'}
                    </p>
                  </div>
                </header>

                  {/* Separadores — tira fina por baixo do cabeçalho, largura total
                      (perguntar / doenças / prevenção) */}
                  {/* Separadores com scroll horizontal CONTROLADO em ecrãs muito
                      estreitos (sem barra visível): nunca cortam palavras nem
                      escondem opções */}
                  <div role="tablist" aria-label="Secções do conhecimento" className="flex items-center gap-1 px-2 py-1.5 shrink-0 border-b border-[#BECABC]/30 dark:border-[#3F493F]/60 bg-white/50 dark:bg-white/5 overflow-x-auto sem-scrollbar">
                    {(
                      [
                        ['perguntar', 'Perguntar'],
                        ['doencas', 'Doenças'],
                        ['prevencao', 'Prevenção'],
                      ] as const
                    ).map(([id, label]) => {
                      const ativo = saberTab === id;
                      return (
                        <button
                          key={id}
                          role="tab"
                          type="button"
                          aria-selected={ativo}
                          onClick={() => {
                            vibrar();
                            setSaberTab(id);
                          }}
                          className={`px-3 py-1.5 rounded-full text-[11px] font-semibold transition active:scale-95 whitespace-nowrap shrink-0 ${
                            ativo
                              ? 'bg-[#00602A] dark:bg-[#1B7A3C] text-white shadow-sm'
                              : 'text-[#3F493F] dark:text-[#BECABC] hover:text-[#181D18] dark:hover:text-white'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Lista rolável de perguntas do utilizador e respostas do RAG local */}
                  {saberTab === 'perguntar' && (
                  <>
                  {/* Lista de mensagens sobre fundo claro (papel de parede da conversa) */}
                  <div ref={listaMensagensRef} role="log" aria-live="polite" aria-label="Conversa com o assistente" className="flex flex-col gap-2.5 flex-1 min-h-0 overflow-y-auto px-3 py-3 bg-[#EEF6F0] dark:bg-black/25">
                    {chatMessages.map((msg) =>
                      msg.role === 'user' ? (
                        <div
                          key={msg.id}
                          className="self-end max-w-[85%] p-3 rounded-2xl bg-[#00602A] dark:bg-[#1B7A3C] text-white shadow-sm min-w-0"
                        >
                          <p className="text-[13px] text-white break-words [overflow-wrap:anywhere]">{msg.body}</p>
                        </div>
                      ) : (
                        <div
                          key={msg.id}
                          className="self-start max-w-[92%] p-3 rounded-2xl bg-white/90 dark:bg-[#1E2620] shadow-sm border border-[#BECABC]/30 dark:border-white/10 text-[#181D18] dark:text-[#DFE4DB] flex flex-col gap-1.5 min-w-0 break-words"
                        >
                          {msg.title && (
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="font-headline text-[13px] sm:text-sm font-bold text-[#00602A] dark:text-[#80DA91]">
                                {msg.title}
                              </p>
                              {msg.confianca && (
                                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-[#D8F5DF] dark:bg-[#1B7A3C]/35 text-[#00602A] dark:text-[#80DA91]">
                                  Confiança: {msg.confianca}
                                </span>
                              )}
                            </div>
                          )}
                          {msg.body && (
                            <p className="text-[13px] text-[#3F493F] dark:text-[#BECABC]">{msg.body}</p>
                          )}
                          {msg.bullets && msg.bullets.length > 0 && (
                            <ul className="flex flex-col gap-0.5">
                              {msg.bullets.map((b, bi) => (
                                <li key={bi} className="flex items-start gap-1.5 text-[13px] text-[#3F493F] dark:text-[#BECABC]">
                                  <i className="bi bi-caret-right-fill text-[#00602A] dark:text-[#80DA91] mt-0.5 shrink-0" aria-hidden="true"></i>
                                  <span>{b}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                          {msg.dica && (
                            <div className="p-2 rounded-lg bg-[#D8F5DF]/70 dark:bg-[#1B7A3C]/25 flex items-start gap-1.5">
                              <i className="bi bi-lightbulb-fill text-[11px] text-[#00602A] dark:text-[#80DA91] mt-0.5 shrink-0" aria-hidden="true"></i>
                              <p className="text-[11px] leading-snug text-[#181D18] dark:text-[#DFE4DB]">
                                <span className="font-bold">Dica:</span> {msg.dica}
                              </p>
                            </div>
                          )}
                          {(msg.fonte || temSuporteVoz()) && (
                            <div className="flex items-center justify-between gap-2 pt-0.5">
                              {msg.fonte ? (
                                <p className="text-[10px] italic text-[#3F493F] dark:text-[#BECABC] min-w-0 truncate">
                                  Fonte: {msg.fonte}
                                </p>
                              ) : (
                                <span />
                              )}
                              {temSuporteVoz() && vozAtiva && (msg.body || msg.bullets || msg.dica) && (
                                <button
                                  type="button"
                                  onClick={() => ouvirMensagem(msg)}
                                  title={mensagemFalada === msg.id ? 'Parar leitura' : 'Ouvir resposta'}
                                  aria-label={mensagemFalada === msg.id ? 'Parar leitura em voz alta' : 'Ouvir resposta em voz alta'}
                                  className={`w-8 h-8 shrink-0 rounded-full flex items-center justify-center transition ${
                                    mensagemFalada === msg.id
                                      ? 'bg-[#00602A] dark:bg-[#1B7A3C] text-white'
                                      : 'text-[#00602A] dark:text-[#80DA91] hover:bg-white/60 dark:hover:bg-white/10'
                                  }`}
                                >
                                  <i className={`bi ${mensagemFalada === msg.id ? 'bi-stop-circle-fill' : 'bi-volume-up-fill'} text-base`} aria-hidden="true"></i>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      ),
                    )}
                  </div>

                  {/* Sugestões rápidas: SÓ no início da conversa (enquanto há
                      apenas a mensagem de boas-vindas). Bug corrigido: antes
                      ficavam sempre lá em cima do campo de escrita, a roubar
                      espaço e a tapar as mensagens. */}
                  {chatMessages.length <= 1 && (
                    <div className="flex flex-wrap gap-2 px-3 pb-1">
                      {QUICK_CHAT_QUERIES.map((item) => (
                        <button
                          key={item.label}
                          type="button"
                          onClick={() => {
                            vibrar();
                            runOfflineChatQuery(item.query);
                          }}
                          className="px-3 py-1.5 rounded-full apple-pill-btn text-[11px] font-semibold text-[#3F493F] dark:text-[#BECABC] hover:text-[#00602A] dark:hover:text-[#80DA91] active:scale-95 transition"
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Formulário de envio de dúvida agronômica */}
                  <form
                    ref={formChatRef}
                    onSubmit={handleChatSubmit}
                    className="flex items-center gap-2 px-2 py-2 border-t border-[#BECABC]/30 dark:border-[#3F493F]/60 shrink-0 bg-white/50 dark:bg-white/5"
                  >
                    <input
                      type="text"
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      onFocus={() => {
                        // fallback extra: alguns WebViews não disparam visualViewport
                        window.setTimeout(() => {
                          formChatRef.current?.scrollIntoView({block: 'nearest'});
                          const lista = listaMensagensRef.current;
                          if (lista) lista.scrollTop = lista.scrollHeight;
                        }, 350);
                      }}
                      placeholder="Digite a sua pergunta..."
                      aria-label="Digite a sua pergunta"
                      className="flex-1 min-w-0 px-4 py-2.5 rounded-full apple-glass-well border-0 text-sm text-[#181D18] dark:text-[#DFE4DB] placeholder:text-[#3F493F] dark:placeholder:text-[#899487] focus:outline-none focus:ring-2 focus:ring-[#00602A]/30"
                    />
                    <button
                      type="submit"
                      aria-label="Enviar pergunta"
                      className="inline-flex items-center justify-center gap-1.5 px-4 sm:px-5 py-2.5 rounded-full bg-[#00602A] dark:bg-[#1B7A3C] text-white shadow-md shadow-[#00602A]/20 hover:opacity-95 transition text-sm font-semibold shrink-0"
                    >
                      <i className="bi bi-send text-base" aria-hidden="true"></i>
                      <span className="hidden sm:inline">Consultar</span>
                    </button>
                  </form>
                  </>
                  )}

                  {/* Fichas de doenças (design 2.2) */}
                  {saberTab === 'doencas' && (
                    <>
                    {/* Filtro por cultura — bug corrigido: antes as doenças de
                        mandioca e milho apareciam sempre misturadas */}
                    <div className="flex items-center gap-1.5 px-3 py-2 shrink-0 border-b border-[#BECABC]/30 dark:border-[#3F493F]/60 bg-white/50 dark:bg-white/5">
                      {(
                        [
                          ['todas', 'Todas'],
                          ['mandioca', '🌿 Mandioca'],
                          ['milho', '🌽 Milho'],
                        ] as const
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          aria-pressed={saberFiltro === id}
                          onClick={() => {
                            vibrar();
                            setSaberFiltro(id);
                          }}
                          className={`px-3 py-1.5 rounded-full text-xs font-semibold active:scale-95 transition ${
                            saberFiltro === id
                              ? 'bg-[#00602A] dark:bg-[#1B7A3C] text-white'
                              : 'apple-pill-btn text-[#3F493F] dark:text-[#BECABC]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-col gap-3 flex-1 min-h-0 overflow-y-auto px-3 py-3 bg-[#EEF6F0] dark:bg-black/25">
                      {(
                        (
                          [
                            ['mandioca', 'Mandioca'],
                            ['milho', 'Milho'],
                          ] as const
                        ).flatMap(([cultura, labelCultura]) =>
                          classesConfig.culturas[cultura].classes
                            .filter((c) => c.id !== 'healthy')
                            .map((c) => ({...c, cultura, labelCultura})),
                        )
                        .filter((c) => saberFiltro === 'todas' || c.cultura === saberFiltro)
                      ).map((c) => (
                        <div key={`${c.cultura}-${c.id}`} className="p-4 rounded-2xl apple-glass-well flex flex-col gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="font-headline text-sm font-bold text-[#181D18] dark:text-[#DFE4DB]">{c.nome}</h3>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold apple-pill-btn text-[#3F493F] dark:text-[#BECABC]">
                              {c.labelCultura}
                            </span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold apple-pill-btn text-[#3F493F] dark:text-[#BECABC]">
                              {c.tipo}
                            </span>
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#FFECD6] text-[#4D2600] dark:bg-[#B25E00]/30 dark:text-[#FFECD6]">
                              Severidade {c.severidade}
                            </span>
                          </div>
                          <p className="text-xs text-[#3F493F] dark:text-[#BECABC] line-clamp-2">{c.descricao}</p>
                          <button
                            type="button"
                            onClick={() => {
                              setSaberTab('perguntar');
                              runOfflineChatQuery(c.chat_query);
                            }}
                            className="self-start inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#00602A] dark:bg-[#1B7A3C] text-white text-xs font-semibold hover:opacity-95 transition"
                          >
                            <i className="bi bi-chat-dots-fill text-xs" aria-hidden="true"></i>
                            <span>Ver tratamento</span>
                          </button>
                        </div>
                      ))}
                    </div>
                    </>
                  )}

                  {/* Fichas de prevenção (design 2.2) */}
                  {saberTab === 'prevencao' && (
                    <>
                    {/* Filtro por cultura (igual ao separador Doenças) */}
                    <div className="flex items-center gap-1.5 px-3 py-2 shrink-0 border-b border-[#BECABC]/30 dark:border-[#3F493F]/60 bg-white/50 dark:bg-white/5">
                      {(
                        [
                          ['todas', 'Todas'],
                          ['mandioca', '🌿 Mandioca'],
                          ['milho', '🌽 Milho'],
                        ] as const
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          aria-pressed={saberFiltro === id}
                          onClick={() => {
                            vibrar();
                            setSaberFiltro(id);
                          }}
                          className={`px-3 py-1.5 rounded-full text-xs font-semibold active:scale-95 transition ${
                            saberFiltro === id
                              ? 'bg-[#00602A] dark:bg-[#1B7A3C] text-white'
                              : 'apple-pill-btn text-[#3F493F] dark:text-[#BECABC]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-col gap-3 flex-1 min-h-0 overflow-y-auto px-3 py-3 bg-[#EEF6F0] dark:bg-black/25">
                      {fichasPrevencao
                        .filter((item) => saberFiltro === 'todas' || item.culturas.includes(saberFiltro))
                        .map((item) => (
                        <div key={item.id} className="p-4 rounded-2xl apple-glass-well flex flex-col gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="font-headline text-sm font-bold text-[#181D18] dark:text-[#DFE4DB]">{item.titulo}</h3>
                            {item.culturas.map((cult) => (
                              <span
                                key={cult}
                                className="px-2 py-0.5 rounded-full text-[10px] font-semibold apple-pill-btn text-[#3F493F] dark:text-[#BECABC] capitalize"
                              >
                                {cult}
                              </span>
                            ))}
                          </div>
                          <p className="text-xs text-[#3F493F] dark:text-[#BECABC] line-clamp-3">{item.resposta}</p>
                          <button
                            type="button"
                            onClick={() => {
                              setSaberTab('perguntar');
                              runOfflineChatQuery(item.titulo);
                            }}
                            className="self-start inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full apple-pill-btn text-[#181D18] dark:text-[#DFE4DB] text-xs font-semibold hover:opacity-90 transition"
                          >
                            <i className="bi bi-chat-dots-fill text-xs text-[#00602A] dark:text-[#80DA91]" aria-hidden="true"></i>
                            <span>Perguntar ao bot</span>
                          </button>
                        </div>
                      ))}
                    </div>
                    </>
                  )}
                </div>

            </section>
          )}

          {/* PAINEL 3: CLIMA & RISCO FITOSSANITÁRIO */}
          {activeView === 'clima' && (
            <section className="flex flex-col gap-5">
              <article className="p-5 sm:p-6 rounded-2xl apple-glass flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-headline text-lg font-semibold text-[#181D18] dark:text-[#DFE4DB]">
                    Localidade: {locName}
                  </h2>
                  <span className="font-mono text-xs text-[#3F493F] dark:text-[#BECABC] tabular-nums">
                    {coords.lat.toFixed(3)}, {coords.lon.toFixed(3)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <form onSubmit={handleLocSearchSubmit} className="relative flex items-center flex-1 min-w-48">
                    <i aria-hidden="true" className="bi bi-search absolute left-3 text-[#3F493F] dark:text-[#899487] text-base pointer-events-none"></i>
                    <input
                      type="search"
                      value={locSearch}
                      onChange={(e) => setLocSearch(e.target.value)}
                      placeholder="Pesquisar cidade..."
                      aria-label="Pesquisar cidade"
                      className="w-full pl-9 pr-4 py-2 rounded-full apple-glass-well border-0 text-sm text-[#181D18] dark:text-[#DFE4DB] placeholder:text-[#3F493F] dark:placeholder:text-[#899487] focus:outline-none focus:ring-2 focus:ring-[#00602A]/30"
                    />
                  </form>
                  <button
                    type="button"
                    onClick={handleGpsClick}
                    disabled={aLocalizar}
                    className="inline-flex items-center gap-1 px-4 py-2 min-h-[48px] rounded-full apple-pill-btn text-xs font-semibold text-[#181D18] dark:text-[#DFE4DB] disabled:opacity-60"
                  >
                    <i className={`bi ${aLocalizar ? 'bi-arrow-repeat' : 'bi-crosshair'} text-sm text-[#00602A] dark:text-[#80DA91]`} aria-hidden="true"></i>
                    <span>{aLocalizar ? 'A localizar…' : 'GPS'}</span>
                  </button>
                  {PRESET_LOCATIONS.map((loc) => (
                    <button
                      key={loc.short}
                      type="button"
                      onClick={() => {
                        setLocName(loc.full);
                        setCoords({lat: loc.lat, lon: loc.lon});
                      }}
                      className="px-3 py-2 rounded-full apple-pill-btn text-xs font-semibold text-[#3F493F] dark:text-[#BECABC] hover:text-[#181D18] dark:hover:text-white"
                    >
                      {loc.short}
                    </button>
                  ))}
                </div>
              </article>

              {weather.status === 'loading' && (
                <article className="p-6 rounded-2xl apple-glass text-sm text-[#3F493F] dark:text-[#BECABC]">
                  A consultar dados meteorológicos reais em Open-Meteo...
                </article>
              )}

              {weather.status === 'live' && weather.tempC !== null && (
                <>
                  <article className="p-5 sm:p-6 rounded-2xl apple-glass flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                      <div className="w-14 h-14 rounded-2xl bg-[#D3E8FF] dark:bg-[#003355] text-[#003355] dark:text-[#D3E8FF] flex items-center justify-center">
                        <i className="bi bi-cloud-sun-fill text-3xl" aria-hidden="true"></i>
                      </div>
                      <div>
                        <p className="font-headline text-3xl sm:text-4xl font-bold text-[#181D18] dark:text-[#DFE4DB] tabular-nums">
                          {Math.round(weather.tempC)}°C
                        </p>
                        <p className="text-xs font-semibold text-[#3F493F] dark:text-[#BECABC]">
                          Dados ao vivo Open-Meteo · {locName}
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 sm:gap-5">
                      <div>
                        <span className="text-xs text-[#3F493F] dark:text-[#BECABC] block">Humidade</span>
                        <span className="font-headline text-lg sm:text-xl font-bold tabular-nums">
                          {weather.humidityPct ?? '--'}%
                        </span>
                      </div>
                      <div>
                        <span className="text-xs text-[#3F493F] dark:text-[#BECABC] block">Vento</span>
                        <span className="font-headline text-lg sm:text-xl font-bold tabular-nums">
                          {weather.windKmh ?? '--'} km/h
                        </span>
                      </div>
                      <div>
                        <span className="text-xs text-[#3F493F] dark:text-[#BECABC] block">Chuva</span>
                        <span className="font-headline text-lg sm:text-xl font-bold tabular-nums">
                          {weather.rainMm ?? 0} mm
                        </span>
                      </div>
                    </div>
                  </article>

                  {weather.days.length > 0 && (
                    <article className="p-5 sm:p-6 rounded-2xl apple-glass flex flex-col gap-3">
                      <h3 className="font-headline text-lg font-semibold text-[#181D18] dark:text-[#DFE4DB]">
                        Previsão de 7 dias e risco fitossanitário
                      </h3>
                      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                        {weather.days.map((d) => (
                          <div
                            key={d.dateLabel}
                            className="p-3 rounded-2xl apple-glass-well flex flex-col items-center gap-1 text-center"
                          >
                            <span className="text-xs font-semibold text-[#3F493F] dark:text-[#BECABC]">{d.dateLabel}</span>
                            <span className="font-headline text-sm font-bold tabular-nums">
                              {d.tempMax}° / {d.tempMin}°
                            </span>
                            <span className="font-mono text-xs text-[#3F493F] dark:text-[#BECABC] tabular-nums">
                              {d.rainMm.toFixed(1).replace('.', ',')} mm
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                                d.risk === 'Alto'
                                  ? 'bg-[#FFDAD6] text-[#93000A] dark:bg-[#93000A]/45 dark:text-[#FFDAD6]'
                                  : d.risk === 'Médio'
                                    ? 'bg-[#FFECD6] text-[#4D2600] dark:bg-[#B25E00]/35 dark:text-[#FFECD6]'
                                    : 'bg-[#D8F5DF] text-[#003916] dark:bg-[#1B7A3C]/35 dark:text-[#ABFFB7]'
                              }`}
                            >
                              {d.risk}
                            </span>
                          </div>
                        ))}
                      </div>
                    </article>
                  )}
                </>
              )}

              <article className="p-5 sm:p-6 rounded-2xl apple-glass flex flex-col gap-4">
                <div>
                  <h3 className="font-headline text-lg font-semibold text-[#181D18] dark:text-[#DFE4DB]">
                    Cálculo de risco em campo (Offline)
                  </h3>
                  <p className="text-sm text-[#3F493F] dark:text-[#BECABC]">
                    Informe os valores medidos no local para calcular o risco fitossanitário sem depender de internet.
                  </p>
                </div>
                <form onSubmit={handleManualClimateSubmit} className="grid grid-cols-2 sm:flex sm:flex-wrap items-end gap-3">
                  <label className="flex flex-col gap-1 text-xs font-semibold text-[#3F493F] dark:text-[#BECABC]">
                    <span>Temperatura (°C)</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      placeholder="Ex.: 26"
                      value={manualClimate.temp}
                      onChange={(e) => setManualClimate((m) => ({...m, temp: e.target.value}))}
                      className="w-full sm:w-28 px-3 py-2.5 min-h-[44px] rounded-xl apple-glass-well border-0 font-mono text-sm text-[#181D18] dark:text-[#DFE4DB]"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-semibold text-[#3F493F] dark:text-[#BECABC]">
                    <span>Humidade (%)</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      placeholder="Ex.: 78"
                      value={manualClimate.hum}
                      onChange={(e) => setManualClimate((m) => ({...m, hum: e.target.value}))}
                      className="w-full sm:w-28 px-3 py-2.5 min-h-[44px] rounded-xl apple-glass-well border-0 font-mono text-sm text-[#181D18] dark:text-[#DFE4DB]"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-semibold text-[#3F493F] dark:text-[#BECABC]">
                    <span>Chuva (mm)</span>
                    <input
                      type="number"
                      step="0.5"
                      inputMode="decimal"
                      placeholder="Ex.: 0"
                      value={manualClimate.rain}
                      onChange={(e) => setManualClimate((m) => ({...m, rain: e.target.value}))}
                      className="w-full sm:w-28 px-3 py-2.5 min-h-[44px] rounded-xl apple-glass-well border-0 font-mono text-sm text-[#181D18] dark:text-[#DFE4DB]"
                    />
                  </label>
                  <button
                    type="submit"
                    className="col-span-2 sm:col-span-1 inline-flex items-center justify-center gap-1.5 px-5 py-2.5 min-h-[48px] rounded-full bg-[#00602A] dark:bg-[#1B7A3C] text-white text-sm font-semibold hover:opacity-95 transition"
                  >
                    <i className="bi bi-calculator text-base" aria-hidden="true"></i>
                    <span>Calcular risco</span>
                  </button>
                </form>

                {manualResult && (
                  <div className="p-4 rounded-2xl apple-glass-well flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm text-[#181D18] dark:text-[#DFE4DB]">
                      Leitura: {manualResult.temp}°C · {manualResult.hum}% humidade · {manualResult.rain} mm chuva
                    </span>
                    <span
                      className={`px-3 py-1 rounded-full text-xs font-semibold ${
                        manualResult.risk === 'Alto'
                          ? 'bg-[#FFDAD6] text-[#93000A] dark:bg-[#93000A]/45 dark:text-[#FFDAD6]'
                          : manualResult.risk === 'Médio'
                            ? 'bg-[#FFECD6] text-[#4D2600] dark:bg-[#B25E00]/35 dark:text-[#FFECD6]'
                            : 'bg-[#D8F5DF] text-[#003916] dark:bg-[#1B7A3C]/35 dark:text-[#ABFFB7]'
                      }`}
                    >
                      Risco {manualResult.risk}
                    </span>
                  </div>
                )}
              </article>
            </section>
          )}

          {/* PAINEL 4: PARCELA & COORDENADAS GPS */}
          {activeView === 'satelite' && (
            <section className="flex flex-col gap-5">
              <article className="p-5 sm:p-6 rounded-2xl apple-glass flex flex-col gap-4">
                <header>
                  <h2 className="font-headline text-xl sm:text-2xl font-bold text-[#181D18] dark:text-[#DFE4DB]">
                    Localização da parcela
                  </h2>
                  <p className="text-sm text-[#3F493F] dark:text-[#BECABC]">
                    Use o GPS para registar onde estão as suas plantas — os diagnósticos ficam associados a este lugar.
                  </p>
                </header>

                {/* Mapa OpenStreetMap — só aparece se a internet carregar mesmo o mapa;
                    offline mostra um cartão limpo "Mapa indisponível" em vez de mapa partido */}
                {mapaEstado === 'ok' && (() => {
                  // Mosaico 3×3 de peças — cada peça falha individualmente sem partir o mapa
                  const m = mosaicoOsm(coords.lat, coords.lon, 13);
                  return (
                    <div className="relative rounded-2xl overflow-hidden border border-white/60 dark:border-white/10 h-72 sm:h-80 bg-[#F0F5EC] dark:bg-[#181D18]">
                      <div className="grid grid-cols-3 grid-rows-3 w-full h-full">
                        {m.tiles.map((src, i) => (
                          <img
                            key={i}
                            src={src}
                            alt=""
                            loading="lazy"
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              // peça que não carrega desaparece — nunca fica o quadrado partido
                              e.currentTarget.style.visibility = 'hidden';
                            }}
                          />
                        ))}
                      </div>
                      {/* Marcador da parcela (posição exata dentro do mosaico) */}
                      <div
                        className="absolute pointer-events-none -translate-x-1/2 -translate-y-full"
                        style={{left: `${m.px}%`, top: `${m.py}%`}}
                      >
                        <i className="bi bi-geo-alt-fill text-3xl text-[#B3261E] drop-shadow" aria-hidden="true"></i>
                      </div>
                      <span className="absolute bottom-1 right-2 text-[10px] px-1.5 py-0.5 rounded bg-white/75 dark:bg-black/55 text-[#3F493F] dark:text-white/70">
                        © OpenStreetMap
                      </span>
                    </div>
                  );
                })()}
                {mapaEstado === 'a-testar' && (
                  <div className="p-6 min-h-36 rounded-2xl apple-glass-well flex flex-col items-center justify-center gap-2 text-center">
                    <i className="bi bi-arrow-repeat animate-spin text-2xl text-[#00602A] dark:text-[#80DA91]" aria-hidden="true"></i>
                    <p className="text-sm text-[#3F493F] dark:text-[#BECABC]">A verificar a ligação ao mapa…</p>
                  </div>
                )}
                {mapaEstado === 'indisponivel' && (
                  <div className="p-6 rounded-2xl apple-glass-well flex flex-col items-center gap-2 text-center">
                    <i className="bi bi-wifi-off text-3xl text-[#00602A] dark:text-[#80DA91]" aria-hidden="true"></i>
                    <p className="font-headline text-base font-semibold text-[#181D18] dark:text-[#DFE4DB]">
                      Mapa indisponível
                    </p>
                    <p className="text-sm text-[#3F493F] dark:text-[#BECABC] max-w-sm">
                      Sem internet não é possível mostrar o mapa. As coordenadas e o GPS continuam a funcionar normalmente.
                    </p>
                    <button
                      type="button"
                      onClick={testarLigacaoMapa}
                      className="mt-1 inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[48px] rounded-full apple-pill-btn text-sm font-semibold text-[#181D18] dark:text-[#DFE4DB] hover:opacity-90 transition"
                    >
                      <i className="bi bi-arrow-clockwise text-base text-[#00602A] dark:text-[#80DA91]" aria-hidden="true"></i>
                      <span>Tentar outra vez</span>
                    </button>
                  </div>
                )}

                {/* Coordenadas da parcela — o mapa abre no navegador do sistema (não parte quando offline) */}
                <div className="rounded-2xl apple-glass-well p-5 sm:p-6 flex flex-col gap-4">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 shrink-0 rounded-2xl bg-[#D8F5DF] dark:bg-[#1B7A3C]/35 text-[#00602A] dark:text-[#80DA91] flex items-center justify-center">
                      <i className="bi bi-geo-alt-fill text-2xl" aria-hidden="true"></i>
                    </div>
                    <div>
                      <p className="font-headline text-lg font-bold text-[#181D18] dark:text-[#DFE4DB] tabular-nums">
                        {coords.lat.toFixed(5)}, {coords.lon.toFixed(5)}
                      </p>
                      <p className="text-sm text-[#3F493F] dark:text-[#BECABC]">{locName}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={handleGpsClick}
                      disabled={aLocalizar}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[48px] rounded-full bg-[#00602A] dark:bg-[#1B7A3C] text-white text-sm font-semibold hover:opacity-95 transition disabled:opacity-60"
                    >
                      <i className={`bi ${aLocalizar ? 'bi-arrow-repeat' : 'bi-crosshair'} text-base`} aria-hidden="true"></i>
                      <span>{aLocalizar ? 'A localizar…' : 'Capturar GPS atual'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        window.open(
                          `https://www.openstreetmap.org/?mlat=${coords.lat}&mlon=${coords.lon}#map=15/${coords.lat}/${coords.lon}`,
                          '_blank',
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[48px] rounded-full apple-pill-btn text-[#181D18] dark:text-[#DFE4DB] text-sm font-semibold hover:opacity-90 transition"
                    >
                      <i className="bi bi-map text-base text-[#00602A] dark:text-[#80DA91]" aria-hidden="true"></i>
                      <span>Abrir no mapa</span>
                    </button>
                  </div>
                  <p className="text-xs text-[#3F493F] dark:text-[#BECABC] flex items-center gap-1.5">
                    <i className="bi bi-info-circle" aria-hidden="true"></i>
                    O GPS funciona offline e guarda a posição da sua parcela nos diagnósticos; o mapa precisa de internet.
                  </p>
                </div>
              </article>
            </section>
          )}

          {/* PAINEL 5: PAINEL EPIDEMIOLÓGICO (extensionistas e administradores) */}
          {activeView === 'epidemiologia' && (
            <Suspense
              fallback={
                <div className="p-8 rounded-2xl apple-glass flex flex-col items-center gap-3">
                  <i className="bi bi-bar-chart-fill text-2xl text-[#00602A] dark:text-[#80DA91]" aria-hidden="true"></i>
                  <p className="text-sm text-[#3F493F] dark:text-[#BECABC]">A abrir o painel…</p>
                </div>
              }
            >
              <EpidemiologyView isOnline={isOnline} onNotify={onNotify} />
            </Suspense>
          )}
        </main>
      </div>

      {/* Barra inferior nativa sólida (apenas telemóvel) — Fase 5 */}
      <nav
        aria-label="Navegação móvel"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bottom-nav-nativa grid grid-cols-5 gap-0.5"
      >
        {navItems.map(([id, icon, label]) => {
          const active = activeView === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => { void vibrar(); setActiveView(id); }}
              aria-current={active ? 'page' : undefined}
              className={`nav-item ${
                active
                  ? 'text-[#14532d] dark:text-[#80DA91]'
                  : 'text-[#3F493F] dark:text-[#BECABC]'
              }`}
            >
              <i className={`bi ${icon} text-[20px]`} aria-hidden="true"></i>
              <span className="nav-label">{id === 'chat' ? 'Saber' : label}</span>
            </button>
          );
        })}
      </nav>

    </div>
  );
}
