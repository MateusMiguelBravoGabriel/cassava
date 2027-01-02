# AgroDoença — Documentação completa da arquitetura do sistema

Sistema fitossanitário **offline-first** para diagnóstico de doenças do **Milho (Zea mays)** e da **Mandioca (Manihot esculenta)** adaptado a **Angola**. Funciona 100% sem internet (diagnóstico por foto, chat agronómico, triagem guiada, voz) e sincroniza com um servidor central quando há ligação.

**Doenças-alvo:** Mosaico Africano da Mandioca (CMD), Bacteriose da Mandioca (CBB), Estriado Castanho (CBSD), Ácaro Verde (CGM), Estria do Milho (MSV), Queima do Norte / Helmintosporiose (NCLB), Cercosporiose, Ferrugem Comum.
**Escala de severidade:** 1–5 do IITA.

---

## 1. Visão geral

```
┌──────────────────────────────────────────────────────────────────┐
│  TELEMOVEL (offline-first)                                       │
│                                                                  │
│  PWA / APK Android (React 19 + Vite + Capacitor)                 │
│  ├── Diagnóstico visual por foto (CNN ONNX no telemóvel)         │
│  ├── Triagem guiada por questionário (sistema especialista)      │
│  ├── Chat agronómico com RAG 100% offline                        │
│  ├── Clima + risco fitossanitário                                │
│  ├── Parcela (GPS + mapa satélite)                               │
│  ├── Painel Epidemiológico (KPIs, mapa, gráficos, CSV/PDF)       │
│  └── TTS — lê as recomendações em voz (pt-PT)                    │
│                                                                  │
│  Armazenamento local: localStorage + IndexedDB                   │
│  → sincroniza quando há internet (background sync)               │
└───────────────────────────────┬──────────────────────────────────┘
                                ▼
┌──────────────────────────────────────────────────────────────────┐
│  SERVIDOR CENTRAL (opcional, quando há internet)                 │
│  FastAPI + SQLite (agrodoenca.py, um único ficheiro)             │
│  ├── /api/diagnostics/sync   recebe lotes de diagnósticos        │
│  ├── /api/diagnostics/stats  agregações para o painel            │
│  ├── /api/diagnostics/geo    pontos georreferenciados            │
│  ├── /api/auth/*             login/registo JWT (OPCIONAL)        │
│  └── /api/clima-risco, /api/chat, /api/classes, etc.             │
└──────────────────────────────────────────────────────────────────┘
```

**Regra de ouro:** o telemóvel nunca depende do servidor. O servidor só enriquece (painel epidemiológico, alertas) e arquiva centralmente. Sem login, sem registo obrigatório.

---

## 2. Fases implementadas

### Plano original

| Fase | Entrega | Estado |
|---|---|---|
| 1 | Triagem guiada (questionário especialista + escala IITA) | ✅ |
| 2 | TTS — recomendações por voz | ✅ |
| 3 | Sincronização central + JWT opcional + stats | ✅ |
| 4 | Painel Epidemiológico (KPIs, mapa, gráficos, exportações) | ✅ |
| 5 | Modelos ONNX retreinados + pipeline de treino | ✅ |
| — | RAG para o chatbot (BM25 offline) | ✅ |
| — | App Android (APK via Capacitor) | ✅ |

### Reengenharia 2.0 (11 fases)

| Fase | Entrega | Estado |
|---|---|---|
| 1 | Auditoria integral (todos os problemas confirmados) | ✅ |
| 2 | Segurança do backend (8.1–8.6 + rate limit + CORS + validadores) | ✅ |
| 3 | Android produto principal (0 PWA, recursos 100% locais) | ✅ |
| 4 | Redesign mobile (landing → "Sobre", lazy loading) | ✅ |
| 5 | Armazenamento IndexedDB + sincronização robusta + backup | ✅ |
| 6 | Matemática da triagem corrigida + memória da câmara | ✅ |
| 7 | Pipeline de treino robusto (checkpoint, métricas CSV/JSON) | ✅ |
| 8 | GPS nativo + voz nativa + acessibilidade 48px | ✅ |
| 9 | Desempenho (7 deps mortas removidas, ONNX a pedido, bundle −54%) | ✅ |
| 10 | APK 2.0 compilada (Gradle 8.7 + JDK 21) | ✅ |
| 11 | Documentação atualizada | ✅ |

---

## 3. Frontend (`src/`)

**Stack:** React 19, Vite 8, TypeScript, Tailwind CSS 4, `bootstrap-icons` (pacote npm, ícones 100% locais/offline), `onnxruntime-web` (carregado a pedido), `react-leaflet`, `recharts`, Capacitor 6 para Android. **Sem PWA** (`vite-plugin-pwa` removido do projeto) e **sem glassmorphism** — todas as superfícies são sólidas (cartões brancos `#ffffff`, fundo `#f2f5f0`, bottom-nav sólida com safe-area).

**Desempenho (Fase 9):** `onnxruntime-web` (o módulo mais pesado) carrega a pedido — só quando o agricultor fotografa uma folha ou carrega um modelo (bundle principal 776 kB → 357 kB, −54%). O Painel Epidemiológico já era lazy (`React.lazy`) e o landing foi substituído por um modal leve "Sobre" (`SobreModal.tsx`).

### 3.1 Componentes (`src/components/`)

- **`DashboardView.tsx`** — o cérebro da app. Gere as vistas organizadas por tarefas do agricultor (design 2.2): **Início** (saudação, estado offline/online, ação principal "Fotografar folha e diagnosticar", atalhos Mandioca/Milho, últimos 3 diagnósticos, ferramentas de campo: Triagem · Clima · Parcela e GPS · Painel), **Diagnóstico** (captura + análise ONNX + resultado em cartão herói verde-escuro com confiança alta/média/baixa), **Triagem** (passo do diagnóstico — questionário sem foto), **Histórico** (separadores Todos · Mandioca · Milho · Alertas, miniaturas, data/hora, pesquisa, cópia de segurança/restaurar/CSV), **Conhecimento** (separadores Perguntar · Doenças · Prevenção; bot RAG offline com respostas em bullets + "Dica:" + fonte citada + leitura por voz; indicador Offline), **Clima**, **Parcela e GPS**, **Painel epidemiológico** (lazy) e **Definições** (tema, texto ampliado, **Voz e Áudio** — ativar leitura e velocidade, idioma, armazenamento, sincronização, sobre). Navegação inferior: **Início · Diagnóstico · Histórico · Conhecimento · Definições**. ⚠️ A ordem física dos blocos no ficheiro não é a ordem das vistas — não apagar blocos por marcadores sem confirmar.
- **`ScreeningQuiz.tsx`** — questionário passo-a-passo da Fase 1. Mostra a escala de severidade IITA e manda o resultado ao histórico (origem `triagem-questionario`).
- **`SyncCard.tsx`** — cartão de Sincronização: estado online/offline, contagem de pendentes e "Sincronizar agora". **Sem login nem conta** — o servidor aceita diagnósticos anónimos.
- **Identidade visual** — a planta de milho do ícone do autor foi recortada do fundo (rembg/u2net) e recomposta sobre o verde da marca `#00602A`, em estilo limpo: mipmaps Android (legado + adaptativo com fundo sólido), splashes, favicon e favicon/ícone web (`public/icon.svg`, `apple-touch-icon.png`, `favicon-32.png`).
- **`EpidemiologyView.tsx`** — Painel Epidemiológico: KPIs, mapa Leaflet com `CircleMarker` (raio ∝ severidade), gráficos Recharts (evolução mensal + distribuição por doença), filtros (província/cultura/período) e exportações CSV (UTF-8 BOM, `;`) e PDF (via `window.print()`).

### 3.2 Motores (`src/utils/`)

- **`visionEngine.ts`** — diagnóstico visual. Controlo de qualidade da foto (blur, luminosidade, rácios de clorose/necrose/ferrugem) → inferência ONNX com `onnxruntime-web` (WASM, carregado a pedido) → softmax → resultado com probabilidades ranqueadas. Sem modelo, usa triagem morfológica baseada em rácios de cor. Caminhos dos modelos relativos (compatível com `base: './'`).
- **`screeningEngine.ts`** — sistema especialista da triagem (matemática corrigida na Fase 6): só contam as perguntas respondidas; máximo por pergunta (melhor peso único); respostas "não sei" não contam; duplicadas vale a última; **empate no topo = inconclusivo**; limiar de compatibilidade 35%. O resultado é um **índice de compatibilidade** (não probabilidade estatística) — a UI mostra "Compatibilidade com os sintomas". Verificações em `tests/verificar_triagem.ts` (10 testes).
- **`armazenamento.ts`** — Fase 5: histórico durável no **IndexedDB** (base `agrodoenca`, loja `historico`), com migração automática dos registos antigos do localStorage (`agrodoenca_historico_v1` — fica como cópia, não é apagado) e fallback para localStorage (`agrodoenca_historico_v2`) em WebView muito antigos. Exportar/importar **cópia de segurança `.json`** com fusão por id (registo mais recente ganha).
- **`gps.ts`** — Fase 8: localização pelo plugin **nativo** `@capacitor/geolocation` (pede a permissão pelo sistema Android — o `navigator.geolocation` web não disparava o prompt no WebView e o GPS nunca marcava). Precisão alta, tolerância 15 s, erros amigáveis com a causa (permissão negada / sinal indisponível / demora).
- **`tts.ts`** — Fase 8: voz pelo plugin **nativo** `@capacitor-community/text-to-speech` (motor TTS do Android, funciona offline; a Web Speech API **não existe** no WebView Android — por isso a voz não funcionava no APK). Fallback Web Speech no navegador. `pt-PT`, velocidade 0.9.
- **`mensagens.ts`** — todas as mensagens de erro em português simples; nunca mostra erros técnicos crus ("Failed to fetch" etc.).
- **`ragEngine.ts`** — RAG do chatbot (ver secção 4).
- **`offlineChat.ts`** — 42 guias agronómicos locais (`www/base_agronomica_offline.json`) com pesquisa léxica, sinónimos do campo e stopwords PT.
- **`syncService.ts`** — Fase 5: cliente da API central. **Sem `VITE_API_URL` configurado é 100% offline** (não aponta para localhost — era causa de falhas de rede no telemóvel). `syncPending` envia em **lotes de 100** com até **5 tentativas** (espera exponencial 1s→8s); `getStats`, `getGeo`.
- **`touch.ts`** — vibração leve (Haptics) nos toques principais.

### 3.3 Dados locais

- **Histórico:** **IndexedDB** (Fase 5) — base `agrodoenca`, loja `historico`; cada registo tem id (UUID ou `t-<timestamp>`), cultura, doença, confiança, severidade, província, `synced`. Migração automática do `localStorage` antigo (`agrodoenca_historico_v1`); espelho de contingência em `agrodoenca_historico_v2` (sem miniaturas se exceder a cota). Cópia de segurança exportável/importável em `.json` (`agrodoenca_backup_YYYY-MM-DD.json`).
- **`src/data/triagem.json`** — perguntas, opções ilustradas e pesos da triagem (mapeia `msv`→sem classe ONNX, `nclb`→`queima_norte`).
- **`src/data/conhecimento_rag.json`** — 21 chunks de conhecimento especializado com fonte citada.
- **Modelos:** `public/modelo_mandioca.onnx` (6 classes) e `public/modelo_milho.onnx` (5 classes) — embutidos no APK e servidos localmente (sem service worker).

### 3.4 Classificação do modelo (`www/classes_campo.json`)

```json
mandioca: [cbb, cbsd, cgm, cmd, healthy, unknown]      // 6 saídas
milho:    [cercosporiose, ferrugem_comum, queima_norte, healthy, unknown]  // 5 saídas
modelo_config: { input_size: 224, layout: NCHW, dtype: float32, normalization: 0_to_1 }
```

A ordem das classes é o **contrato** entre o modelo treinado e a app — nunca mudar de um lado sem mudar do outro.

---

## 4. RAG do chatbot (100% offline)

1. **Base:** `src/data/conhecimento_rag.json` — chunks especializados (sintomas, transmissão, manejo, escala IITA, vetores, saneamento de manivas, nutrição, diagnóstico diferencial, uso seguro de agroquímicos, contexto de Angola) com fonte citada.
2. **Recuperação:** BM25 (k1=1.5, b=0.75) com:
   - IDF tolerante a variações morfológicas (plurais/femininos: "queimadas"↔"queimada", "cinzentas"↔"cinzento");
   - expansão de sinónimos do campo ("macaxeira"="mandioca");
   - bónus para a cultura ativa (aplicado só se houver termos coincidentes — evita falsos positivos).
3. **Resposta:** o melhor chunk como resposta principal + chunks secundários como secções + guias locais relacionados, com **fontes e nível de confiança** (alta/média/baixa).
4. **Evolução futura:** `contextoParaModelo()` devolve o contexto recuperado pronto para aumentar um LLM online (ex.: Gemini) — quando houver internet e chave de API.

---

## 5. Backend central (`agrodoenca.py`)

**Stack:** FastAPI + SQLite (sqlite3 puro, sem ORM) + PyJWT (HS256) + PBKDF2 (260k iterações, stdlib). Tudo num único ficheiro.

### 5.0 Segurança (Fase 2 — reengenharia 2.0, 22 testes em `tests/test_seguranca_backend.py`)

- **Ambientes:** `AGRODOENCA_ENV` (por omissão `desenvolvimento`); em produção, arrancar sem `AGRODOENCA_SECRET_KEY` forte levanta `RuntimeError`.
- **Registo:** `POST /api/auth/register` só cria contas `agricultor` (403 para qualquer outro papel — antes permitia auto-promover a administrador).
- **Gestão de utilizadores:** `POST /api/admin/utilizadores` com `Depends(admin_atual)` (papel `administrador` verificado no servidor).
- **Escrita da base agronómica:** `POST /api/base-agronomica` exige `admin_atual` (era pública).
- **Validação da sincronização:** `SyncRegistoIn` valida id UUID, data ISO, cultura ∈ {mandioca, milho}, doença ∈ classes de `classes_campo.json` + `inconclusivo`, confiança ∈ [0,1], lat ∈ [-90,90], lon ∈ [-180,180], severidade ∈ [1,5]; máximo 200 registos por lote.
- **Rate limit:** 30 pedidos/minuto por IP nos endpoints de escrita (janela deslizante).
- **CORS:** origens explícitas (https://localhost, capacitor://localhost, localhost dev) + `AGRODOENCA_CORS_ORIGINS`; métodos GET/POST.
- **Privacidade da localização:** o endpoint geo devolve coordenadas **aproximadas (2 casas ≈ ±1,1 km)** para pedidos anónimos; coordenadas exatas só para extensionista/administrador autenticado (limite 1000 pontos).

### 5.1 Endpoints

| Método | Rota | Auth | Função |
|---|---|---|---|
| GET | `/health` | — | saúde do serviço |
| GET | `/api/classes` | — | configuração de classes/modelos |
| GET/POST | `/api/base-agronomica` | GET pública / **POST admin** | guias agronómicos |
| GET/POST | `/api/chat` | — | chat server-side |
| POST | `/api/diagnostico` | — | diagnóstico server-side |
| GET/POST | `/api/clima-risco` | — | risco fitossanitário pelo clima |
| POST | `/api/auth/register` | — | criar conta (opcional) |
| POST | `/api/auth/login` | — | token JWT (opcional) |
| GET | `/api/auth/me` | **JWT** | dados do utilizador |
| POST | `/api/admin/utilizadores` | **admin** | criar utilizador com papel (extensionista/admin) |
| POST | `/api/diagnostics/sync` | **pública** | recebe lote de diagnósticos (idempotente por UUID do dispositivo) |
| GET | `/api/diagnostics/stats` | **pública** | agregações: doença/cultura/província/município, evolução mensal, incidência média |
| GET | `/api/diagnostics/geo` | **pública** | até 5000 pontos georreferenciados |
| GET/POST | `/api/historico` | — | histórico server-side |

### 5.2 Tabelas

- `users` — id, nome, email, senha (PBKDF2), papel (`agricultor` | `extensionista` | `administrador`).
- `diagnosticos_sync` — id (TEXT PK = UUID do dispositivo), user_id (NULL se anónimo), criado_em, cultura, doenca, confianca, severidade, latitude, longitude, provincia, municipio, origem.

### 5.3 Sincronização

- O frontend acumula diagnósticos localmente com `synced: false`.
- Quando recupera a internet, `tentarSyncFundo()` envia o lote para `/api/diagnostics/sync`.
- **Idempotência:** o `id` gerado no dispositivo é a chave primária — reenvios não criam duplicados (devolvem `duplicados`).
- Os diagnósticos sincronizados alimentam o Painel Epidemiológico de todos os técnicos.

---

## 6. Modelos de IA (Fase 5)

### 6.1 Modelos atuais (`public/`)

| Modelo | Classes (saída) | Dados de treino | Acurácia |
|---|---|---|---|
| `modelo_mandioca.onnx` (v2) | cbb, cbsd, cgm, cmd, healthy, unknown | iCassava 2019 (Kaggle, Uganda) 600 imgs/classe + 800 unknown | ~69% validação / ~72% amostral (amostra de 300 imgs: cbb 50%, cbsd 74%, cgm 64%, cmd 84%, healthy 58%, unknown 100%) |
| `modelo_milho.onnx` | cercosporiose, ferrugem_comum, queima_norte, healthy, unknown | PlantVillage (Mendeley) | ~96% |

A v2 da mandioca foi treinada com **descongelamento parcial** (`--descongelar 4`): metade das épocas aquece apenas a cabeça de classificação e a seguir destrava os últimos 4 blocos da espinha dorsal MobileNetV3 com taxa de aprendizagem reduzida (LR/5). Este meio-termo melhora de ~64% (v1) para ~69–72% sem exigir hardware de treino pesado. A pseudo-classe `unknown` foi treinada com fotos da outra cultura para **rejeitar folhas fora de escopo** (100% na amostra).

### 6.2 Pipeline de treino (`training/`) — robustecido na Fase 7

```bash
cd training && pip install -r requirements.txt   # inclui onnxscript (exportador do torch 2.5+)
python train_model.py --cultura mandioca --dataset datasets/mandioca --epocas 10 --descongelar 6
python train_model.py --cultura milho --dataset datasets/milho --epocas 10 --descongelar 6
```

- Transfer learning de **MobileNetV3-Small** (leve para WASM/telemóvel).
- `--descongelar N` (meio-termo): aquece só a cabeça de classificação durante metade das épocas e depois liberta os últimos N blocos da espinha dorsal com LR reduzido — **corrigido**: agora congela automaticamente a espinha dorsal no aquecimento (antes, sem `--congelar-caracteristicas`, a rede inteira treinava desde o início e o "descongelar" não fazia nada). Rejeita a combinação com `--congelar-caracteristicas` e `--descongelar ≥ --epocas`.
- **Checkpoint dentro do projeto** (`training/checkpoints/ckpt_<cultura>.pt`) — o antigo `/tmp` apagava-se a cada reinício da máquina. Funciona em Windows 10 e Linux.
- **Classe em falta = erro fatal** com lista das pastas em falta (antes era só um aviso e o modelo saía com saídas trocadas).
- **Métricas completas** do melhor modelo em `training/resultados/<cultura>_metricas.json` e `.csv`: acurácia, precisão, revocação, F1 por classe, macro-F1 e matriz de confusão + semente (42) e todos os hiperparâmetros. Avisa classes com F1 < 0.5.
- Semente aplicada a random/torch (reprodutibilidade).
- Pesos de classe para datasets desbalanceados; validação por época; guarda o melhor modelo.
- Exporta ONNX **autocontido** (pesos embutidos) na ordem exata de `classes_campo.json` — validado com onnxruntime no teste de fumo.
- Para melhorar a mandioca: juntar mais fotos de campo (diagnósticos sincronizados revistos por extensionistas) e repetir o treino — ver `training/README.md`.

---

## 7. App Android (APK)

- **Capacitor 6** (`capacitor.config.json`): `appId com.agrodoenca.app`, `appName AgroDoença`, `webDir dist`, `androidScheme https`, `allowMixedContent false`.
- Plugins nativos (5): `@capacitor/app`, `@capacitor/status-bar` (verde sólido `#14532d`), `@capacitor/haptics` (vibração — `src/utils/touch.ts`), `@capacitor/geolocation` (GPS nativo, Fase 8) e `@capacitor-community/text-to-speech` (voz nativa, Fase 8).
- **Manifest Android:** `ACCESS_COARSE_LOCATION` + `ACCESS_FINE_LOCATION` (necessárias para o prompt de permissão do GPS).
- **Requisitos de build (desde a Fase 10):** JDK **21** + Gradle **8.7** (o plugin TTS 6.1.0 compila com Java 21; o workflow CI também foi atualizado para Java 21).
- Fluxo de build:
  ```bash
  bun run build           # build web (sem PWA — o plugin foi removido do projeto)
  bunx cap sync android   # copia dist/ para android/app/src/main/assets/public
  cd android && ./gradlew assembleDebug
  ```
- **App nativa real:** WebView Capacitor, abre em fullscreen sem barra de navegador, StatusBar verde sólida, layout de telemóvel (contentor `max-width: 430px`), header sólido de 2 linhas e bottom-nav sólida com safe-area. O APK não contém `sw.js`, `manifest.webmanifest` nem nenhum artefacto PWA.
- **Interface 2.1 (reestruturação visual):** cartões sólidos com cantos de 16px e sombras leves (`apple-glass*`), foco visível para uso exterior, animação de entrada de 180 ms (desligada com `prefers-reduced-motion`), texto ampliado opcional (`html.texto-grande`, 18px, persistido em `agrodoenca_texto_grande`).
- **Mapa da parcela tolerante a offline:** antes de mostrar o iframe do OpenStreetMap, a app testa a ligação carregando 1 tile (`tileOsm()`, timeout 6 s) — sem internet real mostra cartão "Mapa indisponível" com botão "Tentar outra vez"; o `navigator.onLine` sozinho engana em redes caídas.
- **CI:** `.github/workflows/build-apk.yml` constrói a APK automaticamente a cada push para `main` (Node 20 + Java **21** temurin + `npm install` + `npm run build` + `npx cap sync android` + `./gradlew assembleDebug`) e publica o APK como artefacto do workflow.
- APK gerado em `android/app/build/outputs/apk/debug/app-debug.apk` (versão debug, instalável diretamente no telemóvel; cópia de distribuição em `releases/AgroDoenca-debug.apk` — validada com `aapt`: pacote `com.agrodoenca.app`, Android 5.1+, permissões GPS e vibração presentes).
- Para publicar na Play Store: gerar keystore de produção, `assembleRelease` e assinar — ver docs do Capacitor.

---

## 8. Offline-First (sem PWA)

- O PWA (service worker + manifest) foi **removido totalmente do projeto** — a app é servida pela APK nativa (Capacitor), que já embute todos os ficheiros no APK, e pela web como site normal.
- **Tudo dentro do APK**: modelos ONNX, ícones bootstrap-icons (woff2 local), fontes de texto (Instrument Sans, Red Hat) — nada depende de CDN nem do Google Fonts; funciona 100% offline.
- **Dados offline:** histórico de diagnósticos guardado no **IndexedDB** (Fase 5, com migração automática do localStorage antigo e cópia de segurança `.json`); o Painel Epidemiológico guarda a última resposta em `agrodoenca_painel_cache` e, sem internet, mostra "Sem conexão. A mostrar dados guardados no telefone." em vez de erros técnicos (todas as mensagens de erro passam por `src/utils/mensagens.ts`).
- **Sincronização sem servidor:** sem `VITE_API_URL` configurado, a app não tenta falar com nenhum servidor (mensagem clara em vez de erros de rede) — os diagnósticos ficam no telefone até o servidor central ser definido.
- Funciona offline: diagnóstico, triagem, chat RAG, TTS, histórico, GPS, painel (cache).
- Precisa de internet apenas para: mapa de satélite/Leaflet, clima, sincronização e atualização do painel.

---

## 9. Segurança e privacidade

- **Sem login na app**: diagnósticos anónimos sincronizam com `user_id NULL`; o frontend já não tem formulários de autenticação (os endpoints `/api/auth/*` mantêm-se no backend para uso administrativo futuro).
- Senhas com PBKDF2 (260k iterações); tokens JWT HS256 com validade configurável.
- **Segurança do backend (Fase 2):** registo só cria `agricultor`; gestão de papéis e escrita da base agronómica exigem `administrador`; sincronização valida UUID/confiança/coordenadas/severidade e limita lotes a 200; rate limit 30/min; CORS restritivo; produção sem chave forte não arranca.
- **Privacidade da localização:** anónimos aparecem no mapa aproximados a ±1,1 km; coordenadas exatas só para técnicos autenticados.
- Em produção: definir `AGRODOENCA_SECRET_KEY` forte e servir atrás de HTTPS.
- Localização é opt-in (botão GPS) e a permissão é pedida pelo plugin nativo.

### Variáveis de ambiente

```
# Backend
AGRODOENCA_ENV=producao                     # produção exige chave forte
AGRODOENCA_SECRET_KEY=chave-secreta-forte   # obrigatória em produção
AGRODOENCA_TOKEN_MIN=1440                   # validade do token JWT (minutos)
AGRODOENCA_CORS_ORIGINS=https://o-seu-dominio  # origens extra do CORS (opcional)

# Frontend (build) — ver .env.example
VITE_API_URL=                               # VAZIO por omissão = app 100% offline;
                                            # preencher para sincronizar com o servidor central
```

---

## 10. Como correr

### Frontend (dev)
```bash
bun install
bun run dev          # dev server Vite
bun run build        # build de produção (sem PWA)
bun run lint         # typecheck tsc
```

### Backend
```bash
pip install -r requirements.txt
uvicorn agrodoenca:app --reload --port 8000
```

### Android
Ver secção 7.

---

## 11. Limitações conhecidas e próximos passos

1. **Modelo da mandioca** — dados de campo reais são difíceis; melhorar com mais fotos locais (o próprio app as recolhe!). Retreinar com `training/` e `--descongelar 4` (o pipeline agora guarda métricas por classe em `training/resultados/` para guiar o esforço).
2. **MSV** não tem classe no modelo visual do milho (PlantVillage não inclui estria) — a deteção de MSV passa pela triagem guiada e pelo chat RAG; alternativa futura: dataset CCMT (Mendeley `bwh3zbpkpv`) que tem Streak virus.
3. **CBSD** — presente no modelo mandioca (iCassava), mas mais dados africanos melhorariam.
4. **CI/CD** — existe `.github/workflows/build-apk.yml` (Node 20 + Java 21 + build da APK como artefacto); passo seguinte: adicionar ao CI os testes de backend (`tests/test_seguranca_backend.py`) e de triagem (`tests/verificar_triagem.ts`).
5. **Painel Epidemiológico** — mapas precisam de internet; considerar tiles offline para províncias-chave.
6. **LLM online** — `contextoParaModelo()` devolve o contexto RAG pronto para um LLM online; a dependência `@google/genai` foi removida na Fase 9 (não era usada) — instalar apenas quando esta função for ativada.
7. **Testes em campo pendentes** — GPS e voz nativos precisam de confirmação num telemóvel real (permissões e voz PT instalada no sistema); o modelo deve ser avaliado com fotos NOVAS, não as do treino.
