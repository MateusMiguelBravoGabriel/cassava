# cassava
## Estado do plano faseado (atualizado)

- **Fase 1 — Concluída:** triagem guiada por questionário (Sistema Especialista) em `src/data/triagem.json` + `src/utils/screeningEngine.ts`, com escala de severidade 1–5 do IITA. Complementa o diagnóstico ONNX quando a inferência visual é incerta.
- **Fase 2 — Concluída:** botão **"Ouvir recomendação"** (Web Speech API, português) no resultado do diagnóstico e na triagem guiada (`src/utils/tts.ts`).
- **Fase 3 — Concluída:** sincronização inteligente com o servidor central:
  - Backend (`agrodoenca.py`): tabelas `users` e `diagnosticos_sync`; endpoints `POST /api/auth/register`, `POST /api/auth/login` (JWT + PBKDF2), `GET /api/auth/me`, `POST /api/diagnostics/sync` (batch idempotente por UUID do dispositivo) e `GET /api/diagnostics/stats` (agregação por província/município/cultura/doença + evolução mensal).
  - Frontend: `src/utils/syncService.ts`, cartão de Sessão & Sincronização (`src/components/SyncCard.tsx`) e Background Sync automático ao recuperar a ligação (`navigator.onLine`).
- **Fase 4 — Concluída:** painel epidemiológico para técnicos em campo (acesso restrito a `extensionista` e `administrador`, definido no login):
  - Backend (`agrodoenca.py`): endpoint `GET /api/diagnostics/geo` — devolve até 5000 registos georreferenciados (lat/lng, cultura, doença, severidade, província, município) para o mapa de calor.
  - Frontend (`src/components/EpidemiologyView.tsx`): KPIs (total de diagnósticos, doença mais prevalente, província mais afetada, incidência média), mapa Leaflet com `CircleMarker` (tiles OpenStreetMap, requer internet), gráficos Recharts (evolução mensal e distribuição por patologia), filtros por província/cultura/período e exportação CSV (UTF-8 com BOM, separado por `;`) e PDF (via impressão).
  - Novas dependências: `react-leaflet`, `leaflet`, `recharts`.
- **Fase 5 — Concluída (pipeline disponível):** treino dos modelos por cultura:
  - `training/train_model.py`: transfer learning de MobileNetV3-Small com export ONNX compatível com o `visionEngine.ts` (entrada 224×224 NCHW, saída na ordem exata de `www/classes_campo.json`), pesos de classe para datasets desbalanceados e validação por época.
  - `training/README.md`: instruções de organização do dataset por classe (cbb/cbsd/cgm/cmd/healthy e cercosporiose/ferrugem_comum/queima_norte/healthy), treino e substituição dos modelos em `public/`.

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
