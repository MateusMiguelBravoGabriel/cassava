// Painel Epidemiológico (Fase 4) — vista para técnicos e gestores
// KPIs, mapa de focos (Leaflet/OpenStreetMap), gráficos analíticos (Recharts)
// e exportação de relatórios (CSV + impressão/PDF via diálogo do navegador).
import {useCallback, useEffect, useMemo, useState} from 'react';
import {MapContainer, TileLayer, CircleMarker, Popup} from 'react-leaflet';
import {BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend} from 'recharts';
import 'leaflet/dist/leaflet.css';
import {getGeo, getStats, type PontoGeo, type StatsEpidemiologicas} from '../utils/syncService';

// Rótulos legíveis das doenças conhecidas (fallback: id bruto)
const ROTULOS_DOENCA: Record<string, string> = {
  cmd: 'CMD (Mosaico)',
  cbb: 'CBB (Bacteriose)',
  cbsd: 'CBSD (Estriado)',
  cgm: 'CGM (Ácaro)',
  msv: 'MSV (Estria)',
  nclb: 'NCLB (Helmintosporiose)',
  queima_norte: 'Queima do Norte',
  cercosporiose: 'Mancha cinzenta',
  ferrugem_comum: 'Ferrugem comum',
  healthy: 'Saudável',
  unknown: 'Indeterminado',
  inconclusivo: 'Inconclusivo',
};

const CORES_DOENCA = ['#00602A', '#B25E00', '#93000A', '#4D2600', '#1B5E8A', '#6F7A6E', '#8A3AB0'];

type FiltroPeriodo = '30' | '90' | '365' | 'todos';

interface EpidemiologyViewProps {
  isOnline: boolean;
  onNotify: (msg: string) => void;
}

export function EpidemiologyView({isOnline, onNotify}: EpidemiologyViewProps) {
  const [stats, setStats] = useState<StatsEpidemiologicas | null>(null);
  const [pontos, setPontos] = useState<PontoGeo[]>([]);
  const [aCarregar, setACarregar] = useState(false);
  // 'semConexao' = estamos a mostrar dados guardados no telefone porque não há rede/backend
  const [semConexao, setSemConexao] = useState(false);
  const [temCache, setTemCache] = useState(false);
  const [filtroProvincia, setFiltroProvincia] = useState('');
  const [filtroCultura, setFiltroCultura] = useState('');
  const [filtroPeriodo, setFiltroPeriodo] = useState<FiltroPeriodo>('todos');

  // Cache local (Fase 7 — offline-first): stats e focos guardados no telefone.
  // VALIDA a forma dos dados antes de usar: se o JSON guardado estiver
  // corrompido/antigo, devolvemos null em vez de mostrar um painel partido.
  const lerCache = useCallback((): {stats: StatsEpidemiologicas; pontos: PontoGeo[]} | null => {
    try {
      const bruto = localStorage.getItem('agrodoenca_painel_cache');
      if (!bruto) return null;
      const dados = JSON.parse(bruto) as {stats: StatsEpidemiologicas; pontos: PontoGeo[]} | null;
      if (!dados || typeof dados !== 'object') return null;
      const s = dados.stats;
      const g = dados.pontos;
      // Campos mínimos que o painel usa — se faltar algum, cache inválida
      if (!s || typeof s.total !== 'number' || typeof s.por_doenca !== 'object' || typeof s.evolucao_mensal !== 'object') return null;
      if (!Array.isArray(g)) return null;
      return {stats: s, pontos: g};
    } catch {
      return null; // JSON corrompido — ignorar a cache
    }
  }, []);

  const carregar = useCallback(async () => {
    // Sem internet: mostrar imediatamente os dados guardados no telefone
    if (!isOnline) {
      const cache = lerCache();
      if (cache) {
        setStats(cache.stats);
        setPontos(cache.pontos ?? []);
        setTemCache(true);
      }
      setSemConexao(true);
      return;
    }
    setACarregar(true);
    try {
      const [s, g] = await Promise.all([
        getStats(filtroProvincia || undefined, filtroCultura || undefined),
        getGeo(),
      ]);
      setStats(s);
      setPontos(g.pontos);
      setSemConexao(false);
      try {
        localStorage.setItem('agrodoenca_painel_cache', JSON.stringify({stats: s, pontos: g.pontos}));
      } catch { /* armazenamento cheio ou indisponível — ignorar silenciosamente */ }
    } catch {
      // Falha de rede/backend: NUNCA mostrar erro técnico em inglês ao agricultor.
      // Usar a cache local guardada no telefone.
      const cache = lerCache();
      if (cache) {
        setStats(cache.stats);
        setPontos(cache.pontos ?? []);
        setTemCache(true);
      }
      setSemConexao(true);
    } finally {
      setACarregar(false);
    }
  }, [isOnline, filtroProvincia, filtroCultura, lerCache]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  // Filtro de período aplicado aos pontos georreferenciados e à evolução mensal
  const pontosFiltrados = useMemo(() => {
    if (filtroPeriodo === 'todos') return pontos;
    const dias = Number(filtroPeriodo);
    const limite = Date.now() - dias * 24 * 60 * 60 * 1000;
    return pontos.filter((p) => new Date(p.data).getTime() >= limite);
  }, [pontos, filtroPeriodo]);

  const evolucaoFiltrada = useMemo(() => {
    if (!stats) return [];
    let entradas = Object.entries(stats.evolucao_mensal);
    if (filtroPeriodo !== 'todos') {
      const meses = Number(filtroPeriodo) / 30;
      entradas = entradas.slice(-Math.max(1, Math.ceil(meses)));
    }
    return entradas.map(([mes, total]) => ({mes, total}));
  }, [stats, filtroPeriodo]);

  const distribuicao = useMemo(() => {
    if (!stats) return [];
    return Object.entries(stats.por_doenca)
      .filter(([id]) => id !== 'healthy')
      .map(([id, valor]) => ({
        nome: ROTULOS_DOENCA[id] ?? id,
        id,
        valor,
      }))
      .sort((a, b) => b.valor - a.valor);
  }, [stats]);

  const kpis = useMemo(() => {
    if (!stats) return null;
    const doencaTop = distribuicao[0]?.nome ?? '—';
    const provinciaTop =
      Object.entries(stats.por_provincia).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '—';
    return {
      total: stats.total,
      doencaTop,
      provinciaTop,
      incidencia: stats.incidencia_media,
    };
  }, [stats, distribuicao]);

  const provincias = useMemo(
    () => Array.from(new Set(pontos.map((p) => p.provincia).filter((p): p is string => !!p))).sort(),
    [pontos]
  );

  function exportarCsv() {
    if (pontosFiltrados.length === 0) return;
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const header = ['Data', 'Cultura', 'Doença', 'Severidade', 'Província', 'Município', 'Latitude', 'Longitude'];
    const rows = pontosFiltrados.map((p) => [
      new Date(p.data).toLocaleString('pt-PT'),
      p.cultura,
      ROTULOS_DOENCA[p.doenca] ?? p.doenca,
      p.severidade ?? '',
      p.provincia ?? '',
      p.municipio ?? '',
      p.lat,
      p.lng,
    ]);
    const csv = '\uFEFF' + [header, ...rows].map((r) => r.map(esc).join(';')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], {type: 'text/csv;charset=utf-8'}));
    const a = document.createElement('a');
    a.href = url;
    a.download = `relatorio_epidemiologico_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onNotify('Relatório CSV exportado.');
  }

  return (
    <section className="flex flex-col gap-5">
      {/* Cabeçalho com filtros e exportação */}
      <article className="p-5 sm:p-6 rounded-2xl apple-glass flex flex-col gap-4 print:shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-headline text-xl sm:text-2xl font-bold text-[#181D18] dark:text-[#DFE4DB]">
              Painel Epidemiológico
            </h1>
            <p className="text-sm text-[#3F493F] dark:text-[#BECABC]">
              Inteligência fitossanitária a partir dos diagnósticos sincronizados
            </p>
          </div>
          <div className="flex flex-wrap gap-2 print:hidden">
            <button
              type="button"
              onClick={exportarCsv}
              disabled={pontosFiltrados.length === 0}
              className="px-4 py-2 rounded-full apple-pill-btn text-xs font-semibold text-[#00602A] dark:text-[#80DA91] disabled:opacity-50"
            >
              ⬇ CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="px-4 py-2 rounded-full apple-pill-btn text-xs font-semibold text-[#3F493F] dark:text-[#BECABC]"
            >
              🖨 PDF/Imprimir
            </button>
            <button
              type="button"
              onClick={() => void carregar()}
              disabled={aCarregar || !isOnline}
              className="px-4 py-2 rounded-full bg-[#00602A] dark:bg-[#1B7A3C] text-white text-xs font-semibold hover:opacity-95 transition disabled:opacity-50"
            >
              {aCarregar ? 'A carregar…' : '↻ Atualizar'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 print:hidden">
          <select
            value={filtroProvincia}
            onChange={(e) => setFiltroProvincia(e.target.value)}
            aria-label="Filtrar por província"
            className="px-3 py-2 rounded-full apple-glass-well border-0 text-xs text-[#181D18] dark:text-[#DFE4DB]"
          >
            <option value="">Todas as províncias</option>
            {provincias.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
          <select
            value={filtroCultura}
            onChange={(e) => setFiltroCultura(e.target.value)}
            aria-label="Filtrar por cultura"
            className="px-3 py-2 rounded-full apple-glass-well border-0 text-xs text-[#181D18] dark:text-[#DFE4DB]"
          >
            <option value="">Todas as culturas</option>
            <option value="mandioca">Mandioca</option>
            <option value="milho">Milho</option>
          </select>
          <select
            value={filtroPeriodo}
            onChange={(e) => setFiltroPeriodo(e.target.value as FiltroPeriodo)}
            aria-label="Filtrar por período"
            className="px-3 py-2 rounded-full apple-glass-well border-0 text-xs text-[#181D18] dark:text-[#DFE4DB]"
          >
            <option value="todos">Todo o período</option>
            <option value="30">Últimos 30 dias</option>
            <option value="90">Últimos 90 dias</option>
            <option value="365">Último ano</option>
          </select>
        </div>

        {semConexao && (
          <div className="p-4 rounded-2xl bg-white dark:bg-[#1c231c] border border-[#e7ece5] dark:border-[#2a332a] shadow-sm flex items-start gap-3">
            <i className="bi bi-wifi-off text-xl text-[#00602A] dark:text-[#80DA91]" aria-hidden="true"></i>
            <p className="text-sm font-semibold text-[#181D18] dark:text-[#DFE4DB] leading-snug">
              Sem conexão. A mostrar dados guardados no telefone.
              {temCache ? '' : ' Ainda não há dados guardados — os totais aparecem a zero até haver conexão.'}
            </p>
          </div>
        )}
      </article>

      {kpis && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {([
            ['Diagnósticos sincronizados', String(kpis.total), 'bi bi-cloud-check-fill'],
            ['Doença mais prevalente', kpis.doencaTop, 'bi bi-virus'],
            ['Província mais afetada', kpis.provinciaTop, 'bi bi-geo-alt-fill'],
            ['Incidência média (IITA)', `${kpis.incidencia} / 5`, 'bi bi-heart-pulse-fill'],
          ] as const).map(([titulo, valor, icone]) => (
            <article key={titulo} className="p-4 sm:p-5 rounded-2xl apple-glass flex flex-col gap-2">
              <div className="flex items-center gap-1.5">
                <i className={`bi ${icone} text-[#00602A] dark:text-[#80DA91]`} aria-hidden="true"></i>
                <span className="text-[11px] font-semibold text-[#3F493F] dark:text-[#BECABC] uppercase tracking-wide">{titulo}</span>
              </div>
              <span className="font-headline text-xl sm:text-2xl font-bold text-[#181D18] dark:text-[#DFE4DB]">{valor}</span>
            </article>
          ))}
        </div>
      )}

      {/* Mapa de focos georreferenciados */}
      <article className="p-5 sm:p-6 rounded-2xl apple-glass flex flex-col gap-3">
        <h2 className="font-headline text-lg font-semibold text-[#181D18] dark:text-[#DFE4DB]">
          Focos georreferenciados ({pontosFiltrados.length})
        </h2>
        <div className="h-80 rounded-2xl overflow-hidden">
          <MapContainer
            center={[-9.5, 16.3]}
            zoom={5}
            scrollWheelZoom
            className="h-full w-full"
          >
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            {pontosFiltrados.map((p) => (
              <CircleMarker
                key={p.id}
                center={[p.lat, p.lng]}
                radius={5 + (p.severidade ?? 2) * 2}
                pathOptions={{
                  color: p.doenca === 'healthy' ? '#00602A' : '#93000A',
                  fillColor: p.doenca === 'healthy' ? '#00602A' : '#B25E00',
                  fillOpacity: 0.6,
                }}
              >
                <Popup>
                  <strong>{ROTULOS_DOENCA[p.doenca] ?? p.doenca}</strong>
                  <br />
                  {p.cultura === 'milho' ? '🌽 Milho' : '🌿 Mandioca'}
                  {p.severidade != null ? ` · Severidade ${p.severidade}/5` : ''}
                  <br />
                  {p.municipio ?? ''} {p.provincia ? `, ${p.provincia}` : ''}
                  <br />
                  {new Date(p.data).toLocaleDateString('pt-PT')}
                </Popup>
              </CircleMarker>
            ))}
          </MapContainer>
        </div>
        <p className="text-[11px] text-[#3F493F] dark:text-[#BECABC]">
          O tamanho do círculo indica a severidade (escala IITA). O mapa requer internet (OpenStreetMap).
        </p>
      </article>

      {/* Gráficos analíticos */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <article className="p-5 sm:p-6 rounded-2xl apple-glass flex flex-col gap-3">
          <h2 className="font-headline text-lg font-semibold text-[#181D18] dark:text-[#DFE4DB]">
            Evolução mensal dos diagnósticos
          </h2>
          {evolucaoFiltrada.length === 0 ? (
            <p className="text-sm text-[#3F493F] dark:text-[#BECABC]">Sem dados sincronizados no período.</p>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={evolucaoFiltrada}>
                  <XAxis dataKey="mes" tick={{fontSize: 11}} />
                  <YAxis allowDecimals={false} tick={{fontSize: 11}} />
                  <Tooltip />
                  <Bar dataKey="total" fill="#00602A" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </article>

        <article className="p-5 sm:p-6 rounded-2xl apple-glass flex flex-col gap-3">
          <h2 className="font-headline text-lg font-semibold text-[#181D18] dark:text-[#DFE4DB]">
            Distribuição por patologia
          </h2>
          {distribuicao.length === 0 ? (
            <p className="text-sm text-[#3F493F] dark:text-[#BECABC]">Sem dados sincronizados.</p>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={distribuicao} dataKey="valor" nameKey="nome" innerRadius={45} outerRadius={80} paddingAngle={2}>
                    {distribuicao.map((_, i) => (
                      <Cell key={i} fill={CORES_DOENCA[i % CORES_DOENCA.length]} />
                    ))}
                  </Pie>
                  <Legend wrapperStyle={{fontSize: 11}} />
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </article>
      </div>
    </section>
  );
}
