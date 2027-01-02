# cassava — AgroDoença

Diagnóstico fitossanitário **offline-first** para **Milho** e **Mandioca** adaptado a **Angola** (escala de severidade 1–5 do IITA).

- **APK Android (reengenharia 2.0):** `releases/AgroDoenca-debug.apk` na branch `refactor/android-offline-first` — Android 5.1+, app 100% offline (GPS nativo, voz nativa em português, modelos ONNX embutidos).
- **Documentação completa:** `docs/ARQUITETURA.md`.

## Reengenharia 2.0 (11 fases) — concluída

| Fase | Entrega |
|---|---|
| 1 | Auditoria integral (todos os problemas confirmados com linhas de código) |
| 2 | **Segurança do backend:** registo só agricultor, papel `administrador` protegido, produção exige `AGRODOENCA_SECRET_KEY`, validadores de dados na sincronização (UUID, confiança, lat/lon, severidade), rate limit 30/min, CORS restritivo, localização aproximada (±1,1 km) para anónimos — `tests/test_seguranca_backend.py` (22 testes) |
| 3 | Android como produto principal (0 PWA, 0 recursos externos, permissões GPS no manifest) |
| 4 | Redesign mobile: landing removida → modal "Sobre", React.lazy no Painel (bundle −44%), avisos de confiança baixa |
| 5 | **Armazenamento local IndexedDB** (com migração automática do localStorage antigo) + sincronização sem localhost, em lotes de 100 com 5 tentativas + cópia de segurança/restauro `.json` |
| 6 | **Matemática da triagem corrigida** (máx por pergunta respondida, "não sei" não conta, empate = inconclusivo) + fuga de memória da câmara resolvida |
| 7 | **Pipeline de treino:** checkpoint na pasta do projeto (não `/tmp`), `--descongelar` corrigido, classe em falta = erro fatal, métricas CSV/JSON (precisão/revocação/F1/macro-F1/matriz de confusão) |
| 8 | **GPS nativo** (`@capacitor/geolocation`) e **voz nativa** (`@capacitor-community/text-to-speech`) — corrige os 2 bugs de campo; acessibilidade 48px |
| 9 | Desempenho: 7 dependências mortas removidas, ONNX a pedido (**bundle principal −54%**), script `clean` multiplataforma |
| 10 | APK 2.0 compilada (Gradle 8.7 + JDK 21) e publicada |
| 11 | Documentação atualizada (este ficheiro + `docs/ARQUITETURA.md`) |

## Design 2.2 (fases A–F) — concluído

Segunda passagem de design, aplicando os desenhos aprovados (interface 2.2 e bot):

- **Navegação final (5 separadores):** **Início · Diagnóstico · Histórico · Conhecimento · Definições** — a triagem passou a passo do diagnóstico e as ferramentas de campo (Triagem, Clima, Parcela e GPS, Painel) ficam no Início.
- **Resultado em cartão herói verde-escuro** com doença em destaque, tipo e **"Confiança: alta/média/baixa"** com barra verde.
- **Conhecimento com separadores Perguntar · Doenças · Prevenção**: fichas das 7 doenças (cultura, tipo, severidade) e fichas de prevenção da base local, com atalhos para perguntar ao bot.
- **Histórico:** separadores grandes **Todos · Mandioca · Milho · Alertas** com ícones, **miniatura** de cada análise e **data e hora** sempre visíveis.
- **Bot do Conhecimento:** boas-vindas "Olá! 👋", respostas com **sinais em bullets**, bloco **"Dica:"** destacado (de guias reais de manejo da base), **fonte citada**, indicador **Offline/Com internet** no cabeçalho e botão 🔊 para **ouvir a resposta** (TTS nativo Android).
- **Definições:** acrescentada a secção **Voz e Áudio** — ativar/desativar a leitura por voz (persistido) e velocidade **Normal/Lenta**.
- APK recompilada com tudo (`releases/AgroDoenca-debug.apk`).

## Reestruturação visual (5 etapas) — concluída

Redesenho completo da interface, usando apenas **princípios de UX** como inspiração (sem copiar layouts, logótipos ou código): simplicidade funcional à la **PlantVillage Nuru**, organização por tarefas à la **Plantix**, acabamento visual à la **Agrio** — sempre com foco em mandioca, milho e utilização real em Angola (sol, pouca internet, pouca experiência tecnológica).

- **Navegação nova (5 separadores):** **Início · Diagnosticar · Triagem · Saber · Mais** — em vez do antigo Diagnóstico/Chat/Clima/Parcela/Painel.
- **Ecrã Início:** saudação, estado offline/online, botão grande "Fotografar folha e diagnosticar", atalhos Mandioca/Milho, últimos diagnósticos e acesso ao conhecimento.
- **Ecrã de resultados organizado:** resultado + tipo, **confiança em baixa/média/alta** (nunca % como probabilidade clínica), sintomas característicos, possibilidades analisadas em barras relativas (sem números), e cartão "Quando procurar ajuda técnica".
- **Triagem** com vista própria (perguntas simples, sem foto, sem internet).
- **Saber** = conhecimento agronómico offline (antigo chat RAG).
- **Mais** = Clima, Parcela e GPS, Painel epidemiológico, Definições.
- **Definições:** tema diurno/noturno, **texto ampliado** (persistido — leitura ao sol), idioma, armazenamento (cópia de segurança/restaurar/CSV) e sincronização.
- **Mapa da parcela robusto:** o OpenStreetMap só aparece depois de um **teste real de ligação** (carregamento de 1 tile com timeout de 6 s); offline mostra cartão limpo "Mapa indisponível" — nunca mapa partido.
- **Fundações visuais:** cantos discretos 16px, sombras leves, foco visível (exterior), animação de entrada de 180 ms com respeito a `prefers-reduced-motion`, superfícies sólidas (sem glassmorphism).

## Estado do plano faseado original (atualizado)

- **Fase 1 — Concluída:** triagem guiada por questionário (Sistema Especialista) em `src/data/triagem.json` + `src/utils/screeningEngine.ts`, com escala de severidade 1–5 do IITA. Complementa o diagnóstico ONNX quando a inferência visual é incerta.
- **Fase 2 — Concluída:** botão **"Ouvir recomendação"** em português — no APK usa o motor de TTS **nativo do Android** (`@capacitor-community/text-to-speech`, funciona offline); no navegador usa Web Speech API como fallback (`src/utils/tts.ts`).
- **Fase 3 — Concluída:** sincronização inteligente com o servidor central:
  - Backend (`agrodoenca.py`): tabelas `users` e `diagnosticos_sync`; endpoints `POST /api/auth/register`, `POST /api/auth/login` (JWT + PBKDF2), `GET /api/auth/me`, `POST /api/diagnostics/sync` (batch idempotente por UUID do dispositivo) e `GET /api/diagnostics/stats` (agregação por província/município/cultura/doença + evolução mensal).
  - Frontend: `src/utils/syncService.ts`, cartão de Sincronização (`src/components/SyncCard.tsx`) e Background Sync automático ao recuperar a ligação (`navigator.onLine`).
  - **Sem login:** a app é offline-first e não tem conta nem autenticação no frontend — `POST /api/diagnostics/sync`, `GET /api/diagnostics/stats` e `GET /api/diagnostics/geo` funcionam sem sessão (o Painel Epidemiológico está aberto a todos, útil em campo com pouca cobertura de internet). Os endpoints `/api/auth/*` mantêm-se no backend para uso administrativo futuro.
- **Fase 4 — Concluída:** painel epidemiológico para técnicos em campo (acesso restrito a `extensionista` e `administrador`, definido no login):
  - Backend (`agrodoenca.py`): endpoint `GET /api/diagnostics/geo` — devolve até 5000 registos georreferenciados (lat/lng, cultura, doença, severidade, província, município) para o mapa de calor.
  - Frontend (`src/components/EpidemiologyView.tsx`): KPIs (total de diagnósticos, doença mais prevalente, província mais afetada, incidência média), mapa Leaflet com `CircleMarker` (tiles OpenStreetMap, requer internet), gráficos Recharts (evolução mensal e distribuição por patologia), filtros por província/cultura/período e exportação CSV (UTF-8 com BOM, separado por `;`) e PDF (via impressão).
  - Novas dependências: `react-leaflet`, `leaflet`, `recharts`.
- **App Android nativa — Concluída:** APK gerada com Capacitor 6 (`appId com.agrodoenca.app`), sem PWA, ícones bootstrap-icons locais (offline), StatusBar verde sólida e layout nativo (430px, bottom-nav sólida, Haptics). Disponível em `releases/AgroDoenca-debug.apk` (instalável direto no telemóvel, Android 5.1+). Build automático no GitHub Actions (`.github/workflows/build-apk.yml`). Documentação completa do sistema em `docs/ARQUITETURA.md`.
- **Fase 5 — Concluída (modelos treinados e substituídos):**
  - Modelos ONNX retreinados e substituídos em `public/modelo_mandioca.onnx` e `public/modelo_milho.onnx`.
  - Dados: mandioca — iCassava 2019 (Kaggle/Uganda, 1000 imgs/classe em cbb, cbsd, cgm, cmd, healthy); milho — PlantVillage (queima_norte, ferrugem_comum, cercosporiose, healthy). A pseudo-classe `unknown` foi treinada com fotos da outra cultura (600+ imgs) para rejeitar folhas fora de escopo.
  - `training/train_model.py`: transfer learning de MobileNetV3-Small com export ONNX compatível com o `visionEngine.ts` (entrada 224×224 NCHW, saída na ordem exata de `www/classes_campo.json`), pesos de classe para datasets desbalanceados, validação por época e opção `--congelar-caracteristicas` (treino rápido em CPU).
  - `training/README.md`: instruções de organização do dataset por classe, treino e substituição dos modelos em `public/`.

## RAG do chatbot (100% offline)

O chat agronómico usa recuperação BM25 sobre uma base de conhecimento fragmentada:

- `src/data/conhecimento_rag.json`: 21 chunks especializados (CMD, CBB, CBSD, CGM, MSV, NCLB/helmintosporiose, cercosporiose, ferrugem, escala IITA 1–5, vetores, saneamento de manivas, nutrição, diagnóstico diferencial, uso seguro de agroquímicos e contexto de Angola), cada um com fonte citada.
- `src/utils/ragEngine.ts`: índice BM25 (k1=1.5, b=0.75) com IDF tolerante a variações morfológicas (plurais e femininos, ex.: "queimadas"/"queimada", "cinzentas"/"cinzento"), expansão de sinónimos do campo, bónus para a cultura ativa e resposta composta com **fontes e nível de confiança**.
- `src/utils/offlineChat.ts`: os 42 guias locais continuam a complementar a resposta.
- `contextoParaModelo()` devolve o contexto recuperado pronto para aumentar um prompt de LLM online (ex.: Gemini), quando o dispositivo tiver internet.

### Variáveis de ambiente

```
# Backend (agrodoenca.py)
AGRODOENCA_ENV=producao                     # produção exige chave forte (RuntimeError sem ela)
AGRODOENCA_SECRET_KEY=chave-secreta-forte   # obrigatória em produção
AGRODOENCA_TOKEN_MIN=1440                   # validade do token JWT (minutos)
AGRODOENCA_CORS_ORIGINS=https://o-seu-dominio  # origens extra do CORS (opcional)

# Frontend (build) — ver .env.example
VITE_API_URL=                               # VAZIO por omissão = app 100% offline;
                                            # preencher com o URL do servidor central para sincronizar
```
