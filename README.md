# cassava
## Estado do plano faseado (atualizado)

- **Fase 1 — Concluída:** triagem guiada por questionário (Sistema Especialista) em `src/data/triagem.json` + `src/utils/screeningEngine.ts`, com escala de severidade 1–5 do IITA. Complementa o diagnóstico ONNX quando a inferência visual é incerta.
- **Fase 2 — Concluída:** botão **"Ouvir recomendação"** (Web Speech API, português) no resultado do diagnóstico e na triagem guiada (`src/utils/tts.ts`).
- **Fase 3 — Concluída:** sincronização inteligente com o servidor central:
  - Backend (`agrodoenca.py`): tabelas `users` e `diagnosticos_sync`; endpoints `POST /api/auth/register`, `POST /api/auth/login` (JWT + PBKDF2), `GET /api/auth/me`, `POST /api/diagnostics/sync` (batch idempotente por UUID do dispositivo) e `GET /api/diagnostics/stats` (agregação por província/município/cultura/doença + evolução mensal).
  - Frontend: `src/utils/syncService.ts`, cartão de Sessão & Sincronização (`src/components/SyncCard.tsx`) e Background Sync automático ao recuperar a ligação (`navigator.onLine`).
- **Fase 4 — Próxima:** dashboard epidemiológico (KPIs, mapa Leaflet, gráficos) — o endpoint `/api/diagnostics/stats` e o `/geo`-like já fornecem os dados.
- **Fase 5 — Parcialmente feita:** modelos ONNX por cultura já integrados no `visionEngine.ts`.

### Variáveis de ambiente do backend

```
AGRODOENCA_SECRET_KEY=chave-secreta-forte   # obrigatória em produção
AGRODOENCA_TOKEN_MIN=1440                   # validade do token JWT (minutos)
```
