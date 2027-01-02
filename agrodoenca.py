"""
AgroDoença — Back-end Leve FastAPI (Apoio Local, Web e Sincronização)
Execução: uvicorn agrodoenca:app --host 0.0.0.0 --port 8000 --reload
"""

from __future__ import annotations

import io
import json
import math
import os
import re
import sqlite3
import unicodedata
import urllib.error
import urllib.request
from contextlib import asynccontextmanager, contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

# Diretórios principais e arquivos estáticos partilhados com o Capacitor (www/)
BASE_DIR = Path(__file__).resolve().parent
WWW_DIR = BASE_DIR / "www"
DB_PATH = BASE_DIR / "agrodoenca_local.db"
CLASSES_PATH = WWW_DIR / "classes_campo.json"
AGRO_BASE_PATH = WWW_DIR / "base_agronomica_offline.json"

# Limite máximo de tamanho para upload de fotografias de folhas (10 MB)
MAX_IMAGE_BYTES = 10 * 1024 * 1024

# Palavras comuns em português ignoradas na tokenização do motor RAG
PORTUGUESE_STOPWORDS = {
    "de", "da", "do", "das", "dos", "na", "no", "nas", "nos", "em", "com",
    "para", "por", "que", "como", "uma", "um", "uns", "umas", "os", "as",
    "ao", "aos", "ou", "se", "tem", "esta", "estao", "meu", "minha", "meus",
    "fica", "ficam", "muito", "muita", "sobre", "entre", "qual", "quais",
}

# Grupos de sinónimos agronômicos para ampliar a abrangência da pesquisa local
SYNONYM_GROUPS = [
    {"mandioca", "macaxeira", "aipim", "manihot"},
    {"milho", "zea"},
    {"amarelo", "amarela", "amarelecimento", "clorose", "clorotico"},
    {"murcha", "murcho", "murchando", "seca", "secando"},
    {"raiz", "raizes", "tuberculo", "tuberculos", "polpa"},
    {"maniva", "manivas", "estaca", "estacas"},
    {"praga", "inseto", "bicho", "lagarta", "broca"},
    {"fungo", "fungos", "mancha", "manchas", "ferrugem", "mofo", "pustula"},
    {"virus", "virose", "mosaico", "estriado"},
    {"bacteria", "bacteriose", "goma", "exsudacao"},
    {"adubo", "deficiencia", "nutriente", "nutrientes", "falta", "carencia"},
    {"biologico", "trichoderma", "beauveria", "bacillus", "mip"},
    {"calcario", "calagem", "acidez", "ph"},
]


# ---------------------------------------------------------------------------
# Banco de Dados SQLite (Embutido — zero configuração externa)
# ---------------------------------------------------------------------------
def init_db() -> None:
    """Cria as tabelas de histórico, utilizadores e sincronização no SQLite."""
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS historico (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                cultura TEXT NOT NULL,
                classe_id TEXT NOT NULL,
                titulo TEXT NOT NULL,
                tipo TEXT NOT NULL,
                confianca REAL NOT NULL,
                talhao TEXT DEFAULT 'Parcela Principal',
                origem TEXT DEFAULT 'onnx-local',
                notas TEXT DEFAULT '',
                criado_em TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                nome TEXT NOT NULL,
                email TEXT NOT NULL UNIQUE,
                senha_hash TEXT NOT NULL,
                papel TEXT NOT NULL DEFAULT 'agricultor',
                criado_em TEXT NOT NULL
            )
            """
        )
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS diagnosticos_sync (
                id TEXT PRIMARY KEY,
                user_id INTEGER REFERENCES users(id),
                criado_em TEXT NOT NULL,
                cultura TEXT NOT NULL,
                doenca TEXT NOT NULL,
                confianca REAL,
                severidade INTEGER,
                latitude REAL,
                longitude REAL,
                provincia TEXT,
                municipio TEXT,
                origem TEXT
            )
            """
        )
        conn.commit()


@contextmanager
def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
    finally:
        conn.close()


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="AgroDoença API",
    description="API leve FastAPI para diagnóstico fitossanitário, RAG agronômico, clima/risco e histórico local.",
    version="1.1.0",
    lifespan=lifespan,
)

# CORS restritivo (Fase 2, 8.6): por defeito apenas as origens conhecidas.
# Configurar em produção com AGRODOENCA_CORS_ORIGINS (separadas por vírgula).
_origens_padrao = [
    "https://localhost",        # WebView Capacitor Android (androidScheme https)
    "capacitor://localhost",    # WebView Capacitor iOS
    "http://localhost:3000",    # dev Vite
    "http://localhost:5173",    # dev Vite alternativo
    "http://localhost:8000",    # mesma origem do servidor (docs em /docs)
]
_origins_env = os.environ.get("AGRODOENCA_CORS_ORIGINS", "").strip()
_origens = [o.strip() for o in _origins_env.split(",") if o.strip()] or _origens_padrao

app.add_middleware(
    CORSMiddleware,
    allow_origins=_origens,
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type"],
)

import hashlib
import hmac
import secrets
from datetime import timedelta

import jwt
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

AMBIENTE = os.environ.get("AGRODOENCA_ENV", "desenvolvimento").strip().lower()
SECRET_KEY = os.environ.get("AGRODOENCA_SECRET_KEY", "").strip()
ALGORITMO_JWT = "HS256"
# Segurança JWT (Fase 2, 8.2): em produção a chave TEM de vir do ambiente e ser forte.
# Fallback inseguro apenas existe em desenvolvimento — em produção a app recusa-se a arrancar.
if AMBIENTE == "producao":
    if not SECRET_KEY or len(SECRET_KEY) < 32 or SECRET_KEY.startswith("trocar-em-producao"):
        raise RuntimeError(
            "AGRODOENCA_SECRET_KEY ausente ou insegura em produção. "
            "Defina uma chave aleatória com ≥32 caracteres (ex.: python3 -c \"import secrets; print(secrets.token_hex(32))\")."
        )
else:
    SECRET_KEY = SECRET_KEY or "chave-de-desenvolvimento-apenas-nao-usar-em-producao"
ALGORITMO_JWT = ALGORITMO_JWT
EXPIRACAO_TOKEN_MINUTOS = int(os.environ.get("AGRODOENCA_TOKEN_MIN", "1440"))
ITERACOES_PBKDF2 = 260_000

bearer_esquema = HTTPBearer(auto_error=False)



def hash_senha(password: str) -> str:
    """Hash de palavra-passe com PBKDF2 (sem dependências nativas)."""
    sal = secrets.token_hex(16)
    derivada = hashlib.pbkdf2_hmac("sha256", password.encode(), sal.encode(), ITERACOES_PBKDF2)
    return f"pbkdf2_sha256${ITERACOES_PBKDF2}${sal}${derivada.hex()}"


def verificar_senha(password: str, armazenada: str) -> bool:
    try:
        _, iteracoes, sal, hex_hash = armazenada.split("$")
        derivada = hashlib.pbkdf2_hmac("sha256", password.encode(), sal.encode(), int(iteracoes))
        return hmac.compare_digest(derivada.hex(), hex_hash)
    except (ValueError, TypeError):
        return False


def criar_token(user_id: int, email: str, papel: str) -> str:
    payload = {
        "sub": str(user_id),
        "email": email,
        "papel": papel,
        "exp": datetime.now(timezone.utc) + timedelta(minutes=EXPIRACAO_TOKEN_MINUTOS),
    }
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITMO_JWT)


def utilizador_atual(
    credenciais: Optional[HTTPAuthorizationCredentials] = Depends(bearer_esquema),
) -> Dict[str, Any]:
    """Dependência FastAPI: valida o token Bearer e devolve os dados do utilizador."""
    if credenciais is None:
        raise HTTPException(status_code=401, detail="Autenticação obrigatória.")
    try:
        payload = jwt.decode(credenciais.credentials, SECRET_KEY, algorithms=[ALGORITMO_JWT])
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Token inválido ou expirado.")
    return {"id": int(payload.get("sub", "0")), "email": payload.get("email"), "papel": payload.get("papel")}

# ---------------------------------------------------------------------------
# Autorização administrativa e proteção anti-spam (Fase 2, 8.1/8.3/8.4)
# ---------------------------------------------------------------------------
def admin_atual(user: Dict[str, Any] = Depends(utilizador_atual)) -> Dict[str, Any]:
    """Dependência FastAPI: exige papel 'administrador' (Fase 2, 8.1/8.3)."""
    if user.get("papel") != "administrador":
        raise HTTPException(status_code=403, detail="Acesso restrito a administradores.")
    return user


# ---------------------------------------------------------------------------
# Proteção anti-spam (Fase 2, 8.4): janela deslizante em memória por IP.
# Leve e sem dependências externas — suficiente para um servidor central pequeno.
# ---------------------------------------------------------------------------
from collections import defaultdict, deque
from time import monotonic

_JANELA_PEDIDOS: Dict[str, deque] = defaultdict(deque)
LIMITE_PEDIDOS = 30       # pedidos por janela
JANELA_SEGUNDOS = 60.0

def verificar_taxa(chave: str) -> None:
    agora = monotonic()
    fila = _JANELA_PEDIDOS[chave]
    while fila and agora - fila[0] > JANELA_SEGUNDOS:
        fila.popleft()
    if len(fila) >= LIMITE_PEDIDOS:
        raise HTTPException(status_code=429, detail="Demasiados pedidos. Tente novamente dentro de um minuto.")
    fila.append(agora)



# ---------------------------------------------------------------------------
# Funções Auxiliares de Texto, RAG e Leitura Segura de JSON
# ---------------------------------------------------------------------------
def normalize_text(text: str) -> str:
    """Remove acentuação e converte o texto para minúsculas."""
    nfkd = unicodedata.normalize("NFKD", text or "")
    no_accents = "".join(c for c in nfkd if not unicodedata.combining(c))
    return no_accents.lower().strip()


def tokenize_rag(text: str) -> List[str]:
    """Extrai palavras relevantes com 2 ou mais caracteres descartando stopwords."""
    norm = normalize_text(text)
    raw_tokens = re.findall(r"[a-z0-9]{2,}", norm)
    return [t for t in raw_tokens if t not in PORTUGUESE_STOPWORDS]


def expand_synonyms(tokens: List[str]) -> List[str]:
    """Expande a consulta com sinónimos agronômicos relacionados."""
    expanded = list(tokens)
    seen = set(tokens)
    for tk in tokens:
        for group in SYNONYM_GROUPS:
            if tk in group:
                for syn in group:
                    if syn not in seen:
                        seen.add(syn)
                        expanded.append(syn)
    return expanded


def load_json_safe(path: Path, default: Any) -> Any:
    """Carrega JSON do disco devolvendo um valor padrão se o ficheiro faltar."""
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


def run_rag_search(query: str, cultura: Optional[str] = None, top_k: int = 4) -> Dict[str, Any]:
    """Executa busca ranqueada na base agronômica offline considerando cultura e sinónimos."""
    registros = load_json_safe(AGRO_BASE_PATH, [])
    if not isinstance(registros, list) or not registros:
        raise HTTPException(status_code=404, detail="Base agronômica offline indisponível em www/base_agronomica_offline.json.")

    base_tokens = tokenize_rag(query)
    if not base_tokens:
        raise HTTPException(status_code=400, detail="Informe palavras-chave de sintoma, praga ou cultura.")

    expanded_tokens = expand_synonyms(base_tokens)
    base_set = set(base_tokens)
    cultura_norm = normalize_text(cultura) if cultura else ""

    ranqueados: List[Dict[str, Any]] = []
    for item in registros:
        culturas_item = [normalize_text(c) for c in item.get("culturas", [])]
        titulo_norm = normalize_text(item.get("titulo", ""))
        palavras_norm = [normalize_text(p) for p in item.get("palavras_chave", [])]
        resposta_norm = normalize_text(item.get("resposta", ""))

        score = 0.0
        if cultura_norm:
            if cultura_norm in culturas_item and len(culturas_item) < 5:
                score += 3.5
            elif cultura_norm in culturas_item:
                score += 1.0

        for tk in expanded_tokens:
            weight = 1.0 if tk in base_set else 0.55
            if tk in titulo_norm:
                score += 4.5 * weight
            if any(tk == p or tk in p for p in palavras_norm):
                score += 3.5 * weight
            if tk in culturas_item:
                score += 3.0 * weight
            if tk in resposta_norm:
                score += 1.4 * weight

        if score > 2.0:
            ranqueados.append({"score": round(score, 2), **item})

    ranqueados.sort(key=lambda x: x["score"], reverse=True)
    top_results = ranqueados[:top_k]

    sintese = ""
    if top_results:
        best = top_results[0]
        sintese = f"{best['titulo']}: {best['resposta']}"

    return {
        "ok": True,
        "consulta": query,
        "cultura": cultura,
        "tokens_utilizados": base_tokens,
        "total_encontrados": len(ranqueados),
        "sintese": sintese,
        "resultados": top_results,
    }


# ---------------------------------------------------------------------------
# Modelos de Validação Pydantic (Corpo das Requisições)
# ---------------------------------------------------------------------------
class ChatRequest(BaseModel):
    q: str = Field(..., min_length=2, max_length=300)
    cultura: Optional[str] = Field(default=None, max_length=40)
    top_k: int = Field(default=4, ge=1, le=10)


class AgroEntryCreate(BaseModel):
    id: str = Field(..., min_length=3, max_length=80)
    culturas: List[str] = Field(..., min_length=1)
    palavras_chave: List[str] = Field(..., min_length=1)
    titulo: str = Field(..., min_length=3, max_length=160)
    resposta: str = Field(..., min_length=10, max_length=2000)


class HistoricoCreate(BaseModel):
    cultura: str = Field(..., min_length=2, max_length=40)
    classe_id: str = Field(..., min_length=1, max_length=60)
    titulo: str = Field(..., min_length=2, max_length=140)
    tipo: str = Field(default="Desconhecido", max_length=40)
    confianca: float = Field(..., ge=0.0, le=100.0)
    talhao: str = Field(default="Parcela Principal", max_length=80)
    origem: str = Field(default="onnx-local", max_length=40)
    notas: str = Field(default="", max_length=500)


class ClimaRiscoRequest(BaseModel):
    lat: float = Field(default=-9.540, ge=-90.0, le=90.0)
    lon: float = Field(default=16.341, ge=-180.0, le=180.0)
    cultura: str = Field(default="mandioca")
    temperatura_c: Optional[float] = Field(default=None, ge=-10.0, le=55.0)
    humidade_pct: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    chuva_mm: Optional[float] = Field(default=None, ge=0.0, le=500.0)


# ---------------------------------------------------------------------------
# Tratamento Global de Erros (Respostas JSON Padronizadas)
# ---------------------------------------------------------------------------
@app.exception_handler(HTTPException)
async def http_exception_handler(_, exc: HTTPException):
    return JSONResponse(
        status_code=exc.status_code,
        content={"ok": False, "erro": exc.detail, "codigo": exc.status_code},
    )


@app.exception_handler(Exception)
async def generic_exception_handler(_, exc: Exception):
    return JSONResponse(
        status_code=500,
        content={
            "ok": False,
            "erro": "Erro interno inesperado no servidor AgroDoença.",
            "detalhe": str(exc),
        },
    )


# ---------------------------------------------------------------------------
# Rotas de Saúde do Serviço, Classes e Base Agronômica (RAG)
# ---------------------------------------------------------------------------
@app.get("/health")
def health_check() -> Dict[str, Any]:
    """Verifica disponibilidade dos modelos ONNX, base local e classes configuradas."""
    base = load_json_safe(AGRO_BASE_PATH, [])
    classes = load_json_safe(CLASSES_PATH, {})
    return {
        "ok": True,
        "servico": "AgroDoença FastAPI",
        "versao": "1.1.0",
        "modelos_disponiveis": {
            "mandioca_onnx": (WWW_DIR / "modelo_mandioca.onnx").exists(),
            "milho_onnx": (WWW_DIR / "modelo_milho.onnx").exists(),
        },
        "base_agronomica_itens": len(base) if isinstance(base, list) else 0,
        "culturas_configuradas": list(classes.get("culturas", {}).keys()) if isinstance(classes, dict) else [],
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }


# ---------------------------------------------------------------------------
# Rotas da Base Agronômica, Classes e Chat RAG Offline
# ---------------------------------------------------------------------------
@app.get("/api/classes")
def get_classes() -> Dict[str, Any]:
    """Devolve o dicionário de classes fitossanitárias e metadados dos modelos ONNX."""
    data = load_json_safe(CLASSES_PATH, None)
    if not data:
        raise HTTPException(status_code=404, detail="Arquivo classes_campo.json não encontrado em www/.")
    return {"ok": True, "dados": data}


@app.get("/api/base-agronomica")
def get_base_agronomica(cultura: Optional[str] = Query(default=None)) -> Dict[str, Any]:
    """Lista os guias da base agronômica local, com filtro opcional por cultura."""
    data = load_json_safe(AGRO_BASE_PATH, None)
    if data is None:
        raise HTTPException(status_code=404, detail="Arquivo base_agronomica_offline.json não encontrado em www/.")
    if cultura:
        c_norm = normalize_text(cultura)
        data = [item for item in data if c_norm in [normalize_text(c) for c in item.get("culturas", [])]]
    return {"ok": True, "total": len(data), "registros": data}


@app.post("/api/base-agronomica")
def add_base_agronomica(
    entry: AgroEntryCreate,
    admin: Dict[str, Any] = Depends(admin_atual),
) -> Dict[str, Any]:
    """Adiciona um novo guia agronômico validado ao ficheiro JSON local.

    Fase 2, 8.3: alteração da base agronómica exige autenticação JWT e papel
    de administrador (antes qualquer pessoa podia escrever).
    """
    data = load_json_safe(AGRO_BASE_PATH, [])
    if not isinstance(data, list):
        data = []
    if any(item.get("id") == entry.id for item in data):
        raise HTTPException(status_code=409, detail=f"Já existe um guia com o id '{entry.id}'.")
    novo = entry.model_dump()
    data.append(novo)
    AGRO_BASE_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    return {"ok": True, "total": len(data), "registro": novo}


@app.get("/api/chat")
def chat_agronomico_get(
    q: str = Query(..., min_length=2, description="Pergunta ou sintoma observado"),
    cultura: Optional[str] = Query(default=None, description="Filtro opcional de cultura"),
    top_k: int = Query(default=4, ge=1, le=10),
) -> Dict[str, Any]:
    """Consulta o motor RAG local via método GET."""
    return run_rag_search(q, cultura, top_k)


@app.post("/api/chat")
def chat_agronomico_post(payload: ChatRequest) -> Dict[str, Any]:
    """Consulta o motor RAG local via método POST com corpo JSON."""
    return run_rag_search(payload.q, payload.cultura, payload.top_k)


# ---------------------------------------------------------------------------
# Rota de Diagnóstico por Imagem (ONNX opcional no servidor ou Pillow real)
# ---------------------------------------------------------------------------
def _softmax(values: List[float]) -> List[float]:
    """Converte logits numéricos da rede neuronal em probabilidades somando 1.0."""
    mx = max(values)
    exps = [math.exp(v - mx) for v in values]
    total = sum(exps) or 1.0
    return [v / total for v in exps]


def _analisar_imagem_servidor(image_bytes: bytes, cultura: str) -> Dict[str, Any]:
    """Executa controlo de qualidade, inferência ONNX (se disponível) e pré-triagem visual na folha."""
    classes_json = load_json_safe(CLASSES_PATH, {})
    cultura_info = classes_json.get("culturas", {}).get(cultura)
    if not cultura_info:
        raise HTTPException(status_code=400, detail=f"Cultura '{cultura}' não suportada. Use 'mandioca' ou 'milho'.")

    classes_list = cultura_info.get("classes", [])
    if not classes_list:
        raise HTTPException(status_code=500, detail="Configuração de classes vazia em classes_campo.json.")

    try:
        from PIL import Image, UnidentifiedImageError
    except ImportError as exc:
        raise HTTPException(
            status_code=503,
            detail="Biblioteca Pillow não instalada no servidor Python. Execute: pip install pillow",
        ) from exc

    try:
        img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    except (UnidentifiedImageError, Exception) as exc:
        raise HTTPException(status_code=422, detail="Não foi possível descodificar o ficheiro como imagem válida.") from exc

    # Recorte central quadrado e redimensionamento para 224x224
    w, h = img.size
    side = min(w, h)
    left = (w - side) // 2
    top = (h - side) // 2
    img_224 = img.crop((left, top, left + side, top + side)).resize((224, 224))

    # Pré-análise de qualidade (luminosidade, nitidez, cobertura foliar) para evitar confusão em foto má
    px_112 = list(img_224.resize((112, 112)).getdata())
    total = max(len(px_112), 1)
    lums = [0.299 * r + 0.587 * g + 0.114 * b for r, g, b in px_112]
    mean_lum = sum(lums) / total

    grad_sum = 0.0
    grad_cnt = 0
    for y in range(1, 111, 2):
        for x in range(1, 111, 2):
            idx = y * 112 + x
            grad_sum += abs(lums[idx + 1] - lums[idx - 1]) + abs(lums[idx + 112] - lums[idx - 112])
            grad_cnt += 1
    blur_score = grad_sum / max(grad_cnt, 1)

    g_cnt = c_cnt = n_cnt = r_cnt = d_cnt = 0
    for r, g, b in px_112:
        if g > r * 1.06 and g > b * 1.08 and g > 48:
            g_cnt += 1
        elif r > 130 and g > 120 and b < 115 and r >= g * 0.86:
            c_cnt += 1
        elif r > 115 and 55 <= g <= 118 and b < 75 and r > g * 1.28:
            r_cnt += 1
        elif r < 82 and g < 84 and b < 75 and abs(r - g) < 22:
            d_cnt += 1
        elif r > b * 1.12 and r > 65 and g < 138:
            n_cnt += 1

    green_ratio = g_cnt / total
    chlorosis_ratio = c_cnt / total
    rust_ratio = r_cnt / total
    dark_ratio = d_cnt / total
    necrosis_ratio = n_cnt / total
    plant_cov = green_ratio + chlorosis_ratio + rust_ratio + dark_ratio + necrosis_ratio

    quality_issue: Optional[str] = None
    if mean_lum < 26:
        quality_issue = "Imagem muito escura. Fotografe com luz natural."
    elif mean_lum > 240:
        quality_issue = "Excesso de brilho/reflexo solar. Repita sem sol direto."
    elif blur_score < 5.0:
        quality_issue = "Foto desfocada. Aproxime a câmara a 20–30 cm e foque a folha."
    elif plant_cov < 0.14:
        quality_issue = "Folha não detetada no centro do enquadramento."

    if quality_issue:
        ranked_q = sorted(
            [
                {
                    "cls": cls,
                    "prob": 92.0 if cls["id"] == "unknown" else round(8.0 / max(len(classes_list) - 1, 1), 1),
                }
                for cls in classes_list
            ],
            key=lambda x: x["prob"],
            reverse=True,
        )
        return {
            "origem": "bloqueio-qualidade",
            "classe": ranked_q[0]["cls"],
            "confianca": ranked_q[0]["prob"],
            "incerto": True,
            "aviso_confusao": quality_issue,
            "distribuicao": [
                {"id": r["cls"]["id"], "nome": r["cls"]["nome"], "probabilidade": r["prob"]}
                for r in ranked_q[:3]
            ],
        }

    # Tenta inferência ONNX real no servidor se onnxruntime + numpy + modelo .onnx estiverem presentes
    model_path = WWW_DIR / f"modelo_{cultura}.onnx"
    if model_path.exists():
        try:
            import numpy as np
            import onnxruntime as ort

            arr = np.asarray(img_224, dtype=np.float32) / 255.0
            nchw = np.transpose(arr, (2, 0, 1))[np.newaxis, ...]
            session = ort.InferenceSession(str(model_path), providers=["CPUExecutionProvider"])
            input_name = session.get_inputs()[0].name
            raw_out = session.run(None, {input_name: nchw})[0][0].tolist()
            if len(raw_out) == len(classes_list):
                is_prob = all(0.0 <= float(v) <= 1.001 for v in raw_out) and abs(sum(float(v) for v in raw_out) - 1.0) < 0.05
                probs = [float(v) for v in raw_out] if is_prob else _softmax([float(v) for v in raw_out])
                ranked = sorted(
                    [{"cls": cls, "prob": round(probs[i] * 100.0, 1)} for i, cls in enumerate(classes_list)],
                    key=lambda x: x["prob"],
                    reverse=True,
                )
                top1, top2 = ranked[0], ranked[1] if len(ranked) > 1 else None
                margin = top1["prob"] - (top2["prob"] if top2 else 0.0)
                incerto = top1["prob"] < 60.0 or margin < 15.0
                return {
                    "origem": "servidor-onnx",
                    "classe": top1["cls"],
                    "confianca": top1["prob"],
                    "incerto": incerto,
                    "aviso_confusao": (
                        f"Margem estreita entre candidatos ({top1['prob']}% vs {top2['prob'] if top2 else 0}%). Confirme antes de aplicar."
                        if incerto
                        else None
                    ),
                    "distribuicao": [
                        {"id": r["cls"]["id"], "nome": r["cls"]["nome"], "probabilidade": r["prob"]}
                        for r in ranked[:3]
                    ],
                }
        except Exception:
            pass

    # Fallback sem ONNX: triagem visual com pontuação distinta e trava de certeza máxima
    healthy_clear = green_ratio > 0.60 and chlorosis_ratio < 0.08 and necrosis_ratio < 0.06 and rust_ratio < 0.04
    scores: List[float] = []
    for cls in classes_list:
        cid = cls["id"]
        if cid == "unknown":
            scores.append(0.03)
        elif cid == "healthy":
            scores.append(0.84 if healthy_clear else max(0.04, green_ratio * 0.22))
        elif cultura == "mandioca":
            if cid == "cmd":
                scores.append(max(0.05, chlorosis_ratio * 2.1 + 0.09 - dark_ratio * 0.35))
            elif cid == "cbsd":
                scores.append(max(0.05, chlorosis_ratio * 1.45 + necrosis_ratio * 0.95 + 0.05))
            elif cid == "cbb":
                scores.append(max(0.05, dark_ratio * 2.3 + necrosis_ratio * 1.6 + 0.04))
            else:
                scores.append(max(0.05, chlorosis_ratio * 1.15 + rust_ratio * 0.75 + 0.06))
        else:
            if cid == "ferrugem_comum":
                scores.append(max(0.05, rust_ratio * 2.8 + chlorosis_ratio * 0.7))
            elif cid == "cercosporiose":
                scores.append(max(0.05, necrosis_ratio * 1.85 + dark_ratio * 0.65 + 0.06))
            else:
                scores.append(max(0.05, dark_ratio * 2.0 + necrosis_ratio * 1.55 + 0.04))

    s_total = sum(scores) or 1.0
    probs = [sc / s_total for sc in scores]
    if not healthy_clear and max(probs) > 0.64:
        max_idx = probs.index(max(probs))
        excess = probs[max_idx] - 0.64
        probs = [
            0.64 if i == max_idx else p + excess / max(len(probs) - 1, 1)
            for i, p in enumerate(probs)
        ]

    ranked = sorted(
        [{"cls": cls, "prob": round(probs[i] * 100.0, 1)} for i, cls in enumerate(classes_list)],
        key=lambda x: x["prob"],
        reverse=True,
    )
    top_item = ranked[0]
    incerto = top_item["cls"]["id"] != "healthy"
    return {
        "origem": "triagem-visual-sem-onnx",
        "classe": top_item["cls"],
        "confianca": top_item["prob"],
        "incerto": incerto,
        "aviso_confusao": (
            f"Sem modelo modelo_{cultura}.onnx em www/. Resultado é apenas pré-triagem visual; carregue o modelo CNN treinado para confirmação."
            if incerto
            else None
        ),
        "distribuicao": [
            {"id": r["cls"]["id"], "nome": r["cls"]["nome"], "probabilidade": r["prob"]}
            for r in ranked[:3]
        ],
        "metricas_cor": {
            "verde": round(green_ratio * 100, 1),
            "clorose_amarelo": round(chlorosis_ratio * 100, 1),
            "ferrugem": round(rust_ratio * 100, 1),
            "necrose_escura": round((necrosis_ratio + dark_ratio) * 100, 1),
            "nitidez": round(blur_score, 1),
        },
    }


@app.post("/api/diagnostico")
async def diagnosticar_folha(
    file: UploadFile = File(...),
    cultura: str = Form("mandioca"),
    salvar_historico: bool = Form(False),
    talhao: str = Form("Parcela Principal"),
) -> Dict[str, Any]:
    """Recebe foto multipart de folha, executa análise fitossanitária e grava no SQLite se solicitado."""
    cultura_norm = normalize_text(cultura)
    if cultura_norm not in ("mandioca", "milho"):
        raise HTTPException(status_code=400, detail="Cultura inválida. Escolha 'mandioca' ou 'milho'.")

    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Envie um ficheiro de imagem válido (JPEG, PNG ou WEBP).")

    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="O ficheiro enviado está vazio.")
    if len(content) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail="Imagem excede o limite de 10 MB.")

    resultado = _analisar_imagem_servidor(content, cultura_norm)
    classe = resultado["classe"]

    # Grava no histórico SQLite apenas quando solicitado explicitamente pelo utilizador
    if salvar_historico:
        with get_db() as conn:
            conn.execute(
                """
                INSERT INTO historico (cultura, classe_id, titulo, tipo, confianca, talhao, origem, criado_em)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    cultura_norm,
                    classe["id"],
                    classe["nome"],
                    classe["tipo"],
                    resultado["confianca"],
                    talhao,
                    resultado["origem"],
                    datetime.now(timezone.utc).isoformat(),
                ),
            )
            conn.commit()

    return {"ok": True, "cultura": cultura_norm, **resultado}


# ---------------------------------------------------------------------------
# Rotas de Clima & Risco Fitossanitário (Sem dados fictícios)
# ---------------------------------------------------------------------------
def _calcular_risco_fitossanitario(
    cultura: str, temp_c: float, hum_pct: float, chuva_mm: float
) -> Dict[str, Any]:
    """Calcula a pontuação de risco fitossanitário (Alto, Moderado, Baixo) com base no clima."""
    cultura_norm = normalize_text(cultura)
    score = 0
    alertas: List[str] = []

    if hum_pct >= 78:
        score += 2
        alertas.append("Humidade elevada favorece fungos foliares e bacterioses.")
    elif hum_pct >= 62:
        score += 1

    if chuva_mm >= 10:
        score += 2
        alertas.append("Chuva intensa aumenta dispersão por respingos no dossel.")
    elif chuva_mm >= 2:
        score += 1

    if 22 <= temp_c <= 30:
        score += 1
        if cultura_norm == "mandioca" and hum_pct < 75:
            alertas.append("Faixa térmica favorável à atividade de mosca-branca e ácaro.")

    if score >= 4:
        nivel = "Alto"
        cor = "error"
    elif score >= 2:
        nivel = "Moderado"
        cor = "warning"
    else:
        nivel = "Baixo"
        cor = "success"

    if not alertas:
        alertas.append("Condições climáticas estáveis; manter inspeção semanal preventiva.")

    return {
        "nivel": nivel,
        "severidade_token": cor,
        "pontuacao": score,
        "temperatura_c": round(temp_c, 1),
        "humidade_pct": round(hum_pct, 1),
        "chuva_mm": round(chuva_mm, 1),
        "alertas": alertas,
    }


def _resolver_clima_risco(payload: ClimaRiscoRequest) -> Dict[str, Any]:
    """Calcula risco offline se receber medições diretas ou consulta Open-Meteo se online."""
    if (
        payload.temperatura_c is not None
        and payload.humidade_pct is not None
        and payload.chuva_mm is not None
    ):
        risco = _calcular_risco_fitossanitario(
            payload.cultura, payload.temperatura_c, payload.humidade_pct, payload.chuva_mm
        )
        return {"ok": True, "fonte": "calculo-local", "risco_atual": risco, "previsao_7d": []}

    # Consulta meteorológica real sem chave de API via Open-Meteo
    url = (
        f"https://api.open-meteo.com/v1/forecast?latitude={payload.lat}&longitude={payload.lon}"
        "&current=temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m"
        "&daily=temperature_2m_max,temperature_2m_min,precipitation_sum"
        "&timezone=auto"
    )
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "AgroDoenca/1.1"})
        with urllib.request.urlopen(req, timeout=5.0) as resp:
            om = json.loads(resp.read().decode("utf-8"))

        cur = om.get("current", {})
        temp = float(cur["temperature_2m"])
        hum = float(cur["relative_humidity_2m"])
        rain = float(cur["precipitation"])
        wind = float(cur["wind_speed_10m"])

        daily = om.get("daily", {})
        dias = []
        dates = daily.get("time", [])
        tmax = daily.get("temperature_2m_max", [])
        tmin = daily.get("temperature_2m_min", [])
        psum = daily.get("precipitation_sum", [])
        for i in range(min(7, len(dates))):
            d_rain = float(psum[i])
            d_max = float(tmax[i])
            d_min = float(tmin[i])
            d_risk = _calcular_risco_fitossanitario(
                payload.cultura, (d_max + d_min) / 2.0, 82.0 if d_rain > 2 else hum, d_rain
            )
            dias.append(
                {
                    "data": dates[i],
                    "temp_max": round(d_max, 1),
                    "temp_min": round(d_min, 1),
                    "chuva_mm": round(d_rain, 1),
                    "risco": d_risk["nivel"],
                }
            )

        return {
            "ok": True,
            "fonte": "open-meteo",
            "vento_kmh": round(wind, 1),
            "risco_atual": _calcular_risco_fitossanitario(payload.cultura, temp, hum, rain),
            "previsao_7d": dias,
        }
    except (urllib.error.URLError, TimeoutError, KeyError, Exception) as exc:
        raise HTTPException(
            status_code=503,
            detail="Sem ligação à internet para consultar Open-Meteo. Envie temperatura_c, humidade_pct e chuva_mm para cálculo offline.",
        ) from exc


@app.post("/api/clima-risco")
def calcular_clima_risco_post(payload: ClimaRiscoRequest) -> Dict[str, Any]:
    """Endpoint POST para calcular risco climático (offline ou Open-Meteo)."""
    return _resolver_clima_risco(payload)


@app.get("/api/clima-risco")
def calcular_clima_risco_get(
    lat: float = Query(default=-9.540, ge=-90.0, le=90.0),
    lon: float = Query(default=16.341, ge=-180.0, le=180.0),
    cultura: str = Query(default="mandioca"),
    temperatura_c: Optional[float] = Query(default=None, ge=-10.0, le=55.0),
    humidade_pct: Optional[float] = Query(default=None, ge=0.0, le=100.0),
    chuva_mm: Optional[float] = Query(default=None, ge=0.0, le=500.0),
) -> Dict[str, Any]:
    """Endpoint GET para consultar clima e risco fitossanitário por coordenadas."""
    payload = ClimaRiscoRequest(
        lat=lat,
        lon=lon,
        cultura=cultura,
        temperatura_c=temperatura_c,
        humidade_pct=humidade_pct,
        chuva_mm=chuva_mm,
    )
    return _resolver_clima_risco(payload)


# ---------------------------------------------------------------------------
# Autenticação JWT e Sincronização Central (Fase 3 do plano de desenvolvimento)
# ---------------------------------------------------------------------------


class RegistoUser(BaseModel):
    nome: str = Field(min_length=2, max_length=200)
    email: str = Field(min_length=5, max_length=200)
    password: str = Field(min_length=8, max_length=128)
    papel: str = "agricultor"


class LoginIn(BaseModel):
    email: str
    password: str


def _classes_conhecidas() -> set:
    """Conjunto de doenças válidas: ids e nomes de classes_campo.json + 'inconclusivo' (triagem)."""
    try:
        config = json.loads(CLASSES_PATH.read_text(encoding="utf-8"))
        vals = set()
        for cult in config.get("culturas", {}).values():
            for c in cult.get("classes", []):
                vals.add(str(c.get("id", "")).lower())
                vals.add(str(c.get("nome", "")).lower())
        vals.add("inconclusivo")
        return vals
    except Exception:
        return set()

_DOENCAS_VALIDAS = _classes_conhecidas()
CULTURAS_VALIDAS = {"mandioca", "milho"}
MAX_REGISTOS_POR_LOTE = 200

def _validar_uuid(valor: str) -> str:
    import uuid as _uuid
    try:
        return str(_uuid.UUID(valor))
    except (ValueError, AttributeError, TypeError):
        raise ValueError("id tem de ser um UUID válido")

def _validar_data_iso(valor: str) -> str:
    from datetime import datetime as _dt
    try:
        _dt.fromisoformat(valor.replace("Z", "+00:00"))
        return valor
    except ValueError:
        raise ValueError("data tem de ser ISO 8601 (ex.: 2025-01-31T12:00:00Z)")

class SyncRegistoIn(BaseModel):
    id: str = Field(min_length=36, max_length=36)
    data: str = Field(min_length=10, max_length=40)
    cultura: str = Field(min_length=3, max_length=20)
    doenca: str = Field(min_length=2, max_length=100)
    confianca: Optional[float] = Field(default=None, ge=0, le=1)
    severidade: Optional[int] = Field(default=None, ge=1, le=5)
    latitude: Optional[float] = Field(default=None, ge=-90, le=90)
    longitude: Optional[float] = Field(default=None, ge=-180, le=180)
    provincia: Optional[str] = Field(default=None, max_length=100)
    municipio: Optional[str] = Field(default=None, max_length=100)
    origem: Optional[str] = Field(default=None, max_length=50)

    @field_validator("id")
    @classmethod
    def _v_id(cls, v: str) -> str:
        return _validar_uuid(v)

    @field_validator("data")
    @classmethod
    def _v_data(cls, v: str) -> str:
        return _validar_data_iso(v)

    @field_validator("cultura")
    @classmethod
    def _v_cultura(cls, v: str) -> str:
        v_norm = v.strip().lower()
        if v_norm not in CULTURAS_VALIDAS:
            raise ValueError(f"cultura inválida: {v!r}")
        return v_norm

    @field_validator("doenca")
    @classmethod
    def _v_doenca(cls, v: str) -> str:
        if _DOENCAS_VALIDAS and v.strip().lower() not in _DOENCAS_VALIDAS:
            raise ValueError(f"doenca desconhecida: {v!r}")
        return v.strip()

class SyncIn(BaseModel):
    registos: List[SyncRegistoIn] = Field(max_length=MAX_REGISTOS_POR_LOTE)


@app.post("/api/auth/register")
def registar_user(dados: RegistoUser) -> Dict[str, Any]:
    """Registo público (Fase 2, 8.1): cria SEMPRE conta de agricultor.

    A escolha do papel no registo público foi removida (elevação de privilégios).
    Contas de extensionista/administrador são criadas apenas por um administrador,
    via POST /api/admin/utilizadores (protegido por token JWT de administrador).
    """
    if dados.papel != "agricultor":
        raise HTTPException(
            status_code=403,
            detail="O registo público cria apenas contas de agricultor. Contacte um administrador.",
        )
    with get_db() as conn:
        existente = conn.execute("SELECT id FROM users WHERE email = ?", (dados.email.lower(),)).fetchone()
        if existente:
            raise HTTPException(status_code=409, detail="Já existe conta com este email.")
        cur = conn.execute(
            "INSERT INTO users (nome, email, senha_hash, papel, criado_em) VALUES (?, ?, ?, ?, ?)",
            (
                dados.nome,
                dados.email.lower(),
                hash_senha(dados.password),
                dados.papel,
                datetime.now(timezone.utc).isoformat(),
            ),
        )
        conn.commit()
        user_id = cur.lastrowid
    token = criar_token(user_id, dados.email.lower(), dados.papel)
    return {"access_token": token, "token_type": "bearer", "nome": dados.nome, "papel": dados.papel}


@app.post("/api/admin/utilizadores")
def criar_utilizador_admin(
    dados: RegistoUser,
    admin: Dict[str, Any] = Depends(admin_atual),
) -> Dict[str, Any]:
    """Criação de extensionistas/administradores (Fase 2, 8.1) — exige JWT de administrador."""
    if dados.papel not in {"agricultor", "extensionista", "administrador"}:
        raise HTTPException(status_code=422, detail="Papel inválido.")
    with get_db() as conn:
        existente = conn.execute("SELECT id FROM users WHERE email = ?", (dados.email.lower(),)).fetchone()
        if existente:
            raise HTTPException(status_code=409, detail="Já existe conta com este email.")
        cur = conn.execute(
            "INSERT INTO users (nome, email, senha_hash, papel, criado_em) VALUES (?, ?, ?, ?, ?)",
            (
                dados.nome,
                dados.email.lower(),
                hash_senha(dados.password),
                dados.papel,
                datetime.now(timezone.utc).isoformat(),
            ),
        )
        conn.commit()
        user_id = cur.lastrowid
    token = criar_token(user_id, dados.email.lower(), dados.papel)
    return {"ok": True, "criado_por": admin.get("email"), "id": user_id, "email": dados.email.lower(), "papel": dados.papel}


@app.post("/api/auth/login")
def login_user(dados: LoginIn) -> Dict[str, Any]:
    """Autentica por email/palavra-passe e devolve um token JWT."""
    with get_db() as conn:
        user = conn.execute("SELECT * FROM users WHERE email = ?", (dados.email.lower(),)).fetchone()
    if not user or not verificar_senha(dados.password, user["senha_hash"]):
        raise HTTPException(status_code=401, detail="Email ou palavra-passe incorretos.")
    token = criar_token(user["id"], user["email"], user["papel"])
    return {"access_token": token, "token_type": "bearer", "nome": user["nome"], "papel": user["papel"]}


@app.get("/api/auth/me")
def me(user: Dict[str, Any] = Depends(utilizador_atual)) -> Dict[str, Any]:
    """Devolve o perfil do utilizador autenticado."""
    with get_db() as conn:
        row = conn.execute("SELECT id, nome, email, papel FROM users WHERE id = ?", (user["id"],)).fetchone()
    if not row:
        raise HTTPException(status_code=401, detail="Utilizador inexistente.")
    return dict(row)


@app.post("/api/diagnostics/sync")
def sync_diagnosticos(payload: SyncIn, request: Request) -> Dict[str, Any]:
    """Receção em lote (batch) de diagnósticos recolhidos offline no frontend.

    O id é o UUID gerado no dispositivo, tornando a operação idempotente:
    reenvios do background sync não criam duplicados.
    Validação reforçada (Fase 2, 8.4): UUID, data ISO, cultura, doença conhecida,
    confiança 0–1, severidade 1–5, coordenadas nos intervalos geográficos,
    máximo de 200 registos por lote e limite de pedidos por minuto.
    """
    verificar_taxa(f"sync:{request.client.host if request.client else 'desconhecido'}")
    ids_ok: List[str] = []
    duplicados: List[str] = []
    with get_db() as conn:
        for r in payload.registos:
            if conn.execute("SELECT 1 FROM diagnosticos_sync WHERE id = ?", (r.id,)).fetchone():
                duplicados.append(r.id)
                continue
            conn.execute(
                """
                INSERT INTO diagnosticos_sync (
                    id, user_id, criado_em, cultura, doenca, confianca, severidade,
                    latitude, longitude, provincia, municipio, origem
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    r.id,
                    None,
                    r.data,
                    r.cultura,
                    r.doenca,
                    r.confianca,
                    r.severidade,
                    r.latitude,
                    r.longitude,
                    r.provincia,
                    r.municipio,
                    r.origem,
                ),
            )
            ids_ok.append(r.id)
        conn.commit()
    return {"ok": True, "ids_sincronizados": ids_ok, "duplicados": duplicados}


@app.get("/api/diagnostics/stats")
def stats_diagnosticos(
    provincia: Optional[str] = Query(default=None),
    cultura: Optional[str] = Query(default=None),
) -> Dict[str, Any]:
    """Agregação por província, município, cultura e doença + evolução mensal (base do dashboard Fase 4)."""
    sql = "SELECT * FROM diagnosticos_sync WHERE 1=1"
    params: List[Any] = []
    if provincia:
        sql += " AND LOWER(provincia) = LOWER(?)"
        params.append(provincia)
    if cultura:
        sql += " AND LOWER(cultura) = LOWER(?)"
        params.append(cultura)

    with get_db() as conn:
        rows = [dict(r) for r in conn.execute(sql, params).fetchall()]

    total = len(rows)

    def contar(chave: str) -> Dict[str, int]:
        contagem: Dict[str, int] = {}
        for r in rows:
            valor = str(r.get(chave) or "desconhecido")
            contagem[valor] = contagem.get(valor, 0) + 1
        return contagem

    evolucao: Dict[str, int] = {}
    incidencias: List[float] = []
    for r in rows:
        mes = str(r.get("criado_em") or "")[:7] or "desconhecido"
        evolucao[mes] = evolucao.get(mes, 0) + 1
        if r.get("severidade") is not None:
            incidencias.append(float(r["severidade"]))

    return {
        "ok": True,
        "total": total,
        "por_doenca": contar("doenca"),
        "por_cultura": contar("cultura"),
        "por_provincia": contar("provincia"),
        "por_municipio": contar("municipio"),
        "incidencia_media": round(sum(incidencias) / len(incidencias), 2) if incidencias else 0,
        "evolucao_mensal": dict(sorted(evolucao.items())),
    }


# ---------------------------------------------------------------------------


@app.get("/api/diagnostics/geo")
def geo_diagnosticos(
    db_limit: int = Query(default=5000, ge=1, le=20000),
    credenciais: Optional[HTTPAuthorizationCredentials] = Depends(bearer_esquema),
) -> Dict[str, Any]:
    """Registos georreferenciados para o mapa de calor do painel epidemiológico (Fase 4).

    Privacidade (Fase 2, 8.5): as coordenadas exatas dos agricultores nunca são
    públicas. Utilizadores anónimos recebem pontos aproximados (arredondados a
    ~0,01° ≈ 1,1 km, suficiente para mapa de calor) e limitados a 1000.
    Extensionistas/administradores autenticados recebem as coordenadas exatas.
    """
    papel = None
    if credenciais is not None:
        try:
            payload = jwt.decode(credenciais.credentials, SECRET_KEY, algorithms=[ALGORITMO_JWT])
            papel = payload.get("papel")
        except jwt.PyJWTError:
            papel = None
    tecnico = papel in {"extensionista", "administrador"}
    limite = db_limit if tecnico else min(db_limit, 1000)

    with get_db() as conn:
        rows = conn.execute(
            """
            SELECT id, criado_em, cultura, doenca, severidade, latitude, longitude, provincia, municipio
            FROM diagnosticos_sync
            WHERE latitude IS NOT NULL AND longitude IS NOT NULL
            ORDER BY criado_em DESC
            LIMIT ?
            """,
            (limite,),
        ).fetchall()
    def _latlng(r):
        if tecnico:
            return r["latitude"], r["longitude"]
        # Aproximação a ~1,1 km para o público (privacidade do agricultor)
        return round(r["latitude"], 2), round(r["longitude"], 2)

    return {
        "ok": True,
        "aproximado": not tecnico,
        "pontos": [
            {
                "id": r["id"],
                "data": r["criado_em"],
                "cultura": r["cultura"],
                "doenca": r["doenca"],
                "severidade": r["severidade"],
                "lat": _latlng(r)[0],
                "lng": _latlng(r)[1],
                "provincia": r["provincia"],
                "municipio": r["municipio"],
            }
            for r in rows
        ],
    }


# ---------------------------------------------------------------------------
# Rotas de Histórico Local (SQLite)
# ---------------------------------------------------------------------------
@app.get("/api/historico")
def listar_historico(limit: int = Query(default=30, ge=1, le=200)) -> Dict[str, Any]:
    """Lista os últimos registos de diagnósticos guardados no banco SQLite."""
    with get_db() as conn:
        rows = conn.execute(
            "SELECT * FROM historico ORDER BY id DESC LIMIT ?", (limit,)
        ).fetchall()
    return {"ok": True, "itens": [dict(r) for r in rows]}


@app.post("/api/historico")
def salvar_historico(item: HistoricoCreate) -> Dict[str, Any]:
    """Insere um novo diagnóstico no histórico persistente SQLite."""
    criado_em = datetime.now(timezone.utc).isoformat()
    with get_db() as conn:
        cur = conn.execute(
            """
            INSERT INTO historico (cultura, classe_id, titulo, tipo, confianca, talhao, origem, notas, criado_em)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                normalize_text(item.cultura),
                item.classe_id,
                item.titulo,
                item.tipo,
                round(item.confianca, 1),
                item.talhao,
                item.origem,
                item.notas,
                criado_em,
            ),
        )
        conn.commit()
        novo_id = cur.lastrowid
    return {
        "ok": True,
        "item": {"id": novo_id, **item.model_dump(), "criado_em": criado_em},
    }


@app.delete("/api/historico/{item_id}")
def remover_historico(item_id: int) -> Dict[str, Any]:
    """Elimina um registo específico do histórico pelo respetivo identificador."""
    with get_db() as conn:
        cur = conn.execute("DELETE FROM historico WHERE id = ?", (item_id,))
        conn.commit()
    if cur.rowcount == 0:
        raise HTTPException(status_code=404, detail="Registo de histórico não encontrado.")
    return {"ok": True, "removido_id": item_id}


# ---------------------------------------------------------------------------
# Servidor de Ficheiros Estáticos (Capacitor / App Local em www/)
# ---------------------------------------------------------------------------
if WWW_DIR.exists():
    @app.get("/")
    def serve_root():
        """Serve a interface HTML principal quando acedida na raiz do servidor."""
        index_file = WWW_DIR / "index.html"
        if index_file.exists():
            return FileResponse(index_file)
        return {"ok": True, "mensagem": "AgroDoença API ativa."}

    app.mount("/", StaticFiles(directory=str(WWW_DIR), html=True), name="www")


# Ponto de entrada para execução local direta com Uvicorn
if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("PORT", 8000))
    uvicorn.run("agrodoenca:app", host="0.0.0.0", port=port, reload=False)
