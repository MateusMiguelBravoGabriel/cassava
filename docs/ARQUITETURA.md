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

| Fase | Entrega | Estado |
|---|---|---|
| 1 | Triagem guiada (questionário especialista + escala IITA) | ✅ |
| 2 | TTS — recomendações por voz | ✅ |
| 3 | Sincronização central + JWT opcional + stats | ✅ |
| 4 | Painel Epidemiológico (KPIs, mapa, gráficos, exportações) | ✅ |
| 5 | Modelos ONNX retreinados + pipeline de treino | ✅ |
| — | RAG para o chatbot (BM25 offline) | ✅ |
| — | App Android (APK via Capacitor) | ✅ |

---

## 3. Frontend (`src/`)

**Stack:** React 19, Vite 8, TypeScript, Tailwind CSS 4, `motion`, `lucide-react`, `bootstrap-icons` (pacote npm, ícones 100% locais/offline), `onnxruntime-web`, `react-leaflet`, `recharts`, Capacitor 6 para Android. **Sem PWA** (`vite-plugin-pwa` removido do projeto) e **sem glassmorphism** — todas as superfícies são sólidas (cartões brancos `#ffffff`, fundo `#f2f5f0`, bottom-nav sólida com safe-area).

### 3.1 Componentes (`src/components/`)

- **`DashboardView.tsx`** — o cérebro da app. Gere as 5 abas (Diagnóstico, Chat, Clima, Parcela, Painel), o histórico local, o background sync, o RAG do chat e a integração de todos os cartões.
- **`ScreeningQuiz.tsx`** — questionário passo-a-passo da Fase 1. Mostra a escala de severidade IITA e manda o resultado ao histórico (origem `triagem-questionario`).
- **`SyncCard.tsx`** — cartão de Sincronização: estado online/offline, contagem de pendentes e "Sincronizar agora". **Sem login nem conta** — o servidor aceita diagnósticos anónimos.
- **Identidade visual** — a planta de milho do ícone do autor foi recortada do fundo (rembg/u2net) e recomposta sobre o verde da marca `#00602A`, em estilo limpo: mipmaps Android (legado + adaptativo com fundo sólido), splashes, favicon e favicon/ícone web (`public/icon.svg`, `apple-touch-icon.png`, `favicon-32.png`).
- **`EpidemiologyView.tsx`** — Painel Epidemiológico: KPIs, mapa Leaflet com `CircleMarker` (raio ∝ severidade), gráficos Recharts (evolução mensal + distribuição por doença), filtros (província/cultura/período) e exportações CSV (UTF-8 BOM, `;`) e PDF (via `window.print()`).

### 3.2 Motores (`src/utils/`)

- **`visionEngine.ts`** — diagnóstico visual. Controlo de qualidade da foto (blur, luminosidade, rácios de clorose/necrose/ferrugem) → inferência ONNX com `onnxruntime-web` (WASM) → softmax → resultado com probabilidades ranqueadas. Sem modelo, usa triagem morfológica baseada em rácios de cor.
- **`screeningEngine.ts`** — sistema especialista da triagem: soma ponderada das respostas normalizada; limiar 35% para "inconclusivo". Consome `src/data/triagem.json`.
- **`ragEngine.ts`** — RAG do chatbot (ver secção 4).
- **`offlineChat.ts`** — 42 guias agronómicos locais (`www/base_agronomica_offline.json`) com pesquisa léxica, sinónimos do campo e stopwords PT.
- **`syncService.ts`** — cliente da API central: token em `agrodoenca_token`, papel em `agrodoenca_papel`, `apiFetch` com Bearer, `syncPending` (lote idempotente), `getStats`, `getGeo`.
- **`tts.ts`** — Web Speech API em `pt-PT` com `falar()` / `pararFala()` / `falarRecomendacoes()`.

### 3.3 Dados locais

- **Histórico:** `localStorage` chave `agrodoenca_historico_v1` — cada registo tem id (UUID ou `t-<timestamp>`), cultura, doença, confiança, severidade, província, `synced`.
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

### 5.1 Endpoints

| Método | Rota | Auth | Função |
|---|---|---|---|
| GET | `/health` | — | saúde do serviço |
| GET | `/api/classes` | — | configuração de classes/modelos |
| GET/POST | `/api/base-agronomica` | — | guias agronómicos |
| GET/POST | `/api/chat` | — | chat server-side |
| POST | `/api/diagnostico` | — | diagnóstico server-side |
| GET/POST | `/api/clima-risco` | — | risco fitossanitário pelo clima |
| POST | `/api/auth/register` | — | criar conta (opcional) |
| POST | `/api/auth/login` | — | token JWT (opcional) |
| GET | `/api/auth/me` | **JWT** | dados do utilizador |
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

### 6.2 Pipeline de treino (`training/`)

```bash
cd training && pip install -r requirements.txt
python train_model.py --cultura mandioca --dataset datasets/mandioca --epocas 10 --descongelar 6
python train_model.py --cultura milho --dataset datasets/milho --epocas 10 --descongelar 6
```

- Transfer learning de **MobileNetV3-Small** (leve para WASM/telemóvel).
- `--descongelar N` (meio-termo): aquece só a cabeça de classificação durante metade das épocas e depois liberta os últimos N blocos da espinha dorsal com LR reduzido — mais preciso que treinar só a cabeça, sem o custo de um treino completo.
- `--congelar-caracteristicas` = modo rápido (só cabeça).
- Pesos de classe para datasets desbalanceados; validação por época; guarda o melhor modelo.
- Exporta ONNX **autocontido** (pesos embutidos) na ordem exata de `classes_campo.json`.
- Para melhorar a mandioca: juntar mais fotos de campo (diagnósticos sincronizados revistos por extensionistas) e repetir o treino — ver `training/README.md`.

---

## 7. App Android (APK)

- **Capacitor 6** (`capacitor.config.json`): `appId com.agrodoenca.app`, `appName AgroDoença`, `webDir dist`, `androidScheme https`, `allowMixedContent false`.
- Plugins nativos: `@capacitor/app`, `@capacitor/status-bar` (verde sólido `#14532d`, sem transparência) e `@capacitor/haptics` (vibração leve nos toques principais — `src/utils/touch.ts`).
- Fluxo de build:
  ```bash
  bun run build           # build web (sem PWA — o plugin foi removido do projeto)
  bunx cap sync android   # copia dist/ para android/app/src/main/assets/public
  cd android && ./gradlew assembleDebug
  ```
- **App nativa real:** WebView Capacitor, abre em fullscreen sem barra de navegador, StatusBar verde sólida, layout de telemóvel (contentor `max-width: 430px`), header sólido de 2 linhas e bottom-nav sólida com safe-area. O APK não contém `sw.js`, `manifest.webmanifest` nem nenhum artefacto PWA.
- **CI:** `.github/workflows/build-apk.yml` constrói a APK automaticamente a cada push para `main` (Node 20 + Java 17 temurin + `npm install` + `npm run build` + `npx cap sync android` + `./gradlew assembleDebug`) e publica o APK como artefacto do workflow.
- APK gerado em `android/app/build/outputs/apk/debug/app-debug.apk` (versão debug, instalável diretamente no telemóvel; cópia de distribuição em `releases/AgroDoenca-debug.apk`).
- Para publicar na Play Store: gerar keystore de produção, `assembleRelease` e assinar — ver docs do Capacitor.
- APK gerado em `android/app/build/outputs/apk/debug/app-debug.apk` (versão debug, instalável diretamente no telemóvel).
- Para publicar na Play Store: gerar keystore de produção, `assembleRelease` e assinar — ver docs do Capacitor.

---

## 8. Offline-First (sem PWA)

- O PWA (service worker + manifest) foi **removido totalmente do projeto** — a app é servida pela APK nativa (Capacitor), que já embute todos os ficheiros no APK, e pela web como site normal.
- **Tudo dentro do APK**: modelos ONNX, ícones bootstrap-icons (woff2 local), fontes de texto (Instrument Sans, Red Hat) — nada depende de CDN nem do Google Fonts; funciona 100% offline.
- **Dados offline:** diagnósticos e histórico guardados em localStorage; o Painel Epidemiológico guarda a última resposta em `agrodoenca_painel_cache` e, sem internet, mostra "Sem conexão. A mostrar dados guardados no telefone." em vez de erros técnicos (todas as mensagens de erro passam por `src/utils/mensagens.ts`).
- Funciona offline: diagnóstico, triagem, chat RAG, TTS, histórico, GPS, painel (cache).
- Precisa de internet apenas para: mapa de satélite/Leaflet, clima, sincronização e atualização do painel.

---

## 9. Segurança e privacidade

- **Sem login na app**: diagnósticos anónimos sincronizam com `user_id NULL`; o frontend já não tem formulários de autenticação (os endpoints `/api/auth/*` mantêm-se no backend para uso administrativo futuro).
- Senhas com PBKDF2 (260k iterações); tokens JWT HS256 com validade configurável.
- Em produção: definir `AGRODOENCA_SECRET_KEY` forte e servir atrás de HTTPS.
- Localização é opt-in (botão GPS).

### Variáveis de ambiente

```
# Backend
AGRODOENCA_SECRET_KEY=chave-secreta-forte   # obrigatória em produção
AGRODOENCA_TOKEN_MIN=1440                   # validade do token JWT (minutos)

# Frontend (build)
VITE_API_URL=http://localhost:8000          # URL do servidor central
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

1. **Modelo da mandioca** — dados de campo reais são difíceis; melhorar com mais fotos locais (o próprio app as recolhe!). Retreinar com `training/` e `--descongelar 6`.
2. **MSV** não tem classe no modelo visual do milho (PlantVillage não inclui estria) — a deteção de MSV passa pela triagem guiada e pelo chat RAG; alternativa futura: dataset CCMT (Mendeley `bwh3zbpkpv`) que tem Streak virus.
3. **CBSD** — presente no modelo mandioca (iCassava), mas mais dados africanos melhorariam.
4. **CI/CD** — não existe GitHub Actions; sugestão: workflow com `tsc`, `build`, TestClient e (opcional) build automático do APK.
5. **Painel Epidemiológico** — mapas precisam de internet; considerar tiles offline para províncias-chave.
6. **LLM online** — `@google/genai` instalado e `contextoParaModelo()` pronto; falta ativar com `VITE_GEMINI_API_KEY`.
