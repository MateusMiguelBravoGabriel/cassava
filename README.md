# cassava
## Estado do plano faseado (atualizado)

- **Fase 1 — Concluída:** triagem guiada por questionário (Sistema Especialista) em `src/data/triagem.json` + `src/utils/screeningEngine.ts`, com escala de severidade 1–5 do IITA. Complementa o diagnóstico ONNX quando a inferência visual é incerta.
- **Fase 2 — Concluída:** botão **"Ouvir recomendação"** (Web Speech API, português) no resultado do diagnóstico e na triagem guiada (`src/utils/tts.ts`).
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

### Variáveis de ambiente do backend

```
AGRODOENCA_SECRET_KEY=chave-secreta-forte   # obrigatória em produção
AGRODOENCA_TOKEN_MIN=1440                   # validade do token JWT (minutos)
```
