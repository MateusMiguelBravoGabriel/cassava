# Testes de segurança do backend (FASE 2 — reengenharia AgroDoença 2.0)
# Executar:  python3 tests/test_seguranca_backend.py
# (usa uma base de dados temporária isolada; não toca na DB real)
import os, sys, uuid, tempfile
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import agrodoenca as a
from fastapi.testclient import TestClient

# DB temporária isolada
tmp = tempfile.mkdtemp()
a.DB_PATH = os.path.join(tmp, 'teste.db')
a.init_db() if hasattr(a, 'init_db') else None
client = TestClient(a.app)

ok = []
def check(nome, cond):
    ok.append((nome, cond))
    print(('✓' if cond else '✗ FALHOU'), nome)

# 1. health
r = client.get('/health'); check('health', r.status_code == 200)

# 2. 8.1 — registo público NÃO pode criar admin/extensionista
r = client.post('/api/auth/register', json={'nome':'Teste','email':'a@teste.com','password':'12345678','papel':'administrador'})
check('8.1 registo público recusa admin (403)', r.status_code == 403)
r = client.post('/api/auth/register', json={'nome':'Teste','email':'a@teste.com','password':'12345678','papel':'extensionista'})
check('8.1 registo público recusa extensionista (403)', r.status_code == 403)
r = client.post('/api/auth/register', json={'nome':'Teste','email':'a@teste.com','password':'12345678'})
check('8.1 registo público cria agricultor', r.status_code == 200 and r.json()['papel'] == 'agricultor')

# login agricultor e token
r = client.post('/api/auth/login', json={'email':'a@teste.com','password':'12345678'})
tok_agr = r.json()['access_token']; check('login agricultor', r.status_code == 200)
h_agr = {'Authorization': f'Bearer {tok_agr}'}

# 3. agricultor não usa endpoint admin
r = client.post('/api/admin/utilizadores', json={'nome':'X','email':'x@teste.com','password':'12345678','papel':'administrador'}, headers=h_agr)
check('8.1 agricultor bloqueado no endpoint admin (403)', r.status_code == 403)

# sem mecanismo de admin no ambiente de teste, tentar sem token → 401
r = client.post('/api/admin/utilizadores', json={'nome':'X','email':'x@teste.com','password':'12345678','papel':'administrador'})
check('8.3 admin endpoint sem token (401)', r.status_code == 401)

# 4. 8.4 — validação do sync
reg_ok = {'id': str(uuid.uuid4()), 'data': '2025-01-31T12:00:00Z', 'cultura':'mandioca', 'doenca':'cbb', 'confianca':0.8, 'severidade':3, 'latitude':-8.8, 'longitude':13.2}
r = client.post('/api/diagnostics/sync', json={'registos':[reg_ok]})
check('8.4 sync válido aceito', r.status_code == 200 and len(r.json()['ids_sincronizados']) == 1)
r = client.post('/api/diagnostics/sync', json={'registos':[reg_ok]})
check('8.4 idempotente (duplicado)', r.status_code == 200 and len(r.json()['duplicados']) == 1)
for campo, valor, nome in [
    ('id','nao-e-uuid','id não-UUID rejeitado'),
    ('cultura','tomate','cultura desconhecida rejeitada'),
    ('doenca','gripe_avaria','doença desconhecida rejeitada'),
]:
    reg = dict(reg_ok); reg['id'] = str(uuid.uuid4()); reg[campo] = valor
    r = client.post('/api/diagnostics/sync', json={'registos':[reg]})
    check(f'8.4 {nome}', r.status_code == 422)
reg = dict(reg_ok); reg['id'] = str(uuid.uuid4()); reg['confianca'] = 1.5
r = client.post('/api/diagnostics/sync', json={'registos':[reg]})
check('8.4 confiança >1 rejeitada', r.status_code == 422)
reg = dict(reg_ok); reg['id'] = str(uuid.uuid4()); reg['latitude'] = 95.0
r = client.post('/api/diagnostics/sync', json={'registos':[reg]})
check('8.4 latitude >90 rejeitada', r.status_code == 422)
reg = dict(reg_ok); reg['id'] = str(uuid.uuid4()); reg['severidade'] = 7
r = client.post('/api/diagnostics/sync', json={'registos':[reg]})
check('8.4 severidade >5 rejeitada', r.status_code == 422)
reg = dict(reg_ok); reg['id'] = str(uuid.uuid4()); reg['data'] = 'ontem'
r = client.post('/api/diagnostics/sync', json={'registos':[reg]})
check('8.4 data não-ISO rejeitada', r.status_code == 422)
regs = [dict(reg_ok, id=str(uuid.uuid4())) for _ in range(201)]
r = client.post('/api/diagnostics/sync', json={'registos': regs})
check('8.4 lote >200 rejeitado (422)', r.status_code == 422)

# 5. 8.5 — geo público aproximado
reg = dict(reg_ok); reg['id'] = str(uuid.uuid4()); reg['latitude'] = -8.836689; reg['longitude'] = 13.234321
client.post('/api/diagnostics/sync', json={'registos':[reg]})
r = client.get('/api/diagnostics/geo')
todos = r.json()['pontos']
check('8.5 geo público aproximado (2 casas)', r.json()['aproximado'] == True and all(p['lat'] == round(p['lat'], 2) and p['lng'] == round(p['lng'], 2) for p in todos))

# 6. stats continuam públicos
r = client.get('/api/diagnostics/stats'); check('stats público OK', r.status_code == 200)

# 7. base agronómica GET público; POST sem token → 401
r = client.get('/api/base-agronomica'); check('8.3 GET base agronómica público', r.status_code == 200)
r = client.post('/api/base-agronomica', json={'id':'x1','titulo':'t','culturas':['mandioca'],'conteudo':'c'})
check('8.3 POST base agronómica sem token (401)', r.status_code == 401)
r = client.post('/api/base-agronomica', json={'id':'x1','titulo':'t','culturas':['mandioca'],'conteudo':'c'}, headers=h_agr)
check('8.3 POST base agronómica com agricultor (403)', r.status_code == 403)

print()
falhas = [n for n,c in ok if not c]
print(f"RESULTADO: {len(ok)-len(falhas)}/{len(ok)} testes OK" + ("" if not falhas else f" — FALHAS: {falhas}"))
