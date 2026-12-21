// Teste de verificação do motor de triagem (FASE 6)
// Executar: npx tsc --noEmit && node com bun:  bun run tests/verificar_triagem.ts
// Prova que a matemática corrigida (máximo por pergunta respondida) dá os
// resultados esperados e que a versão antiga estava distorcida.
import {diagnosticarTriagem} from '../src/utils/screeningEngine';
import type {TriagemResposta} from '../src/utils/screeningEngine';

let falhas = 0;
function verificar(nome: string, cond: boolean) {
  console.log((cond ? '✓' : '✗ FALHOU'), nome);
  if (!cond) falhas++;
}

// --- Cenário 1: mandioca com sintomas clássicos de CMD (mosaico + folhas distorcidas + material de campo doente)
const r1: TriagemResposta[] = [
  {questionId: 'q_manchas', optionId: 'mosaico_amarelo'},
  {questionId: 'q_forma_folha', optionId: 'distorcidas_enroladas'},
  {questionId: 'q_caule_goma', optionId: 'seiva_normal'},
  {questionId: 'q_vigor', optionId: 'pequena_definhada'},
  {questionId: 'q_origem_material', optionId: 'campo_doente'},
];
const c1 = diagnosticarTriagem('mandioca', r1);
verificar('C1: deteta CMD', c1.doenca?.id === 'cmd');
verificar('C1: índice de compatibilidade alto (>=0.75)', c1.confianca >= 0.75);
verificar('C1: não inconclusivo', !c1.inconclusivo);

// --- Cenário 2: mandioca com sintomas clássicos de CBB (manchas encharcadas + queima de bordas + goma)
const r2: TriagemResposta[] = [
  {questionId: 'q_manchas', optionId: 'manchas_encharcadas'},
  {questionId: 'q_forma_folha', optionId: 'queima_bordas'},
  {questionId: 'q_caule_goma', optionId: 'goma_amarelada'},
  {questionId: 'q_vigor', optionId: 'murcha'},
  {questionId: 'q_origem_material', optionId: 'material_sadio'},
];
const c2 = diagnosticarTriagem('mandioca', r2);
verificar('C2: deteta CBB', c2.doenca?.id === 'cbb');
verificar('C2: índice próximo de 1.0 (>=0.9) — o bug antigo dava ~0.81', c2.confianca >= 0.9);

// --- Cenário 3: tudo "não sei" → inconclusivo (perguntas úteis = 0)
const r3: TriagemResposta[] = [
  {questionId: 'q_manchas', optionId: 'folha_normal'},
  {questionId: 'q_forma_folha', optionId: 'forma_normal'},
  {questionId: 'q_caule_goma', optionId: 'nao_sei_caule'},
  {questionId: 'q_vigor', optionId: 'vigor_normal'},
  {questionId: 'q_origem_material', optionId: 'material_sadio'},
];
const c3 = diagnosticarTriagem('mandioca', r3);
verificar('C3: planta saudável → inconclusivo (sem doença proposta)', c3.inconclusivo && c3.doenca === null);

// --- Cenário 4: respostas duplicadas — vale a última
const r4: TriagemResposta[] = [
  {questionId: 'q_manchas', optionId: 'manchas_encharcadas'},
  {questionId: 'q_manchas', optionId: 'mosaico_amarelo'}, // última substitui
  {questionId: 'q_forma_folha', optionId: 'distorcidas_enroladas'},
  {questionId: 'q_caule_goma', optionId: 'seiva_normal'},
  {questionId: 'q_vigor', optionId: 'pequena_definhada'},
  {questionId: 'q_origem_material', optionId: 'campo_doente'},
];
const c4 = diagnosticarTriagem('mandioca', r4);
verificar('C4: duplicada → vale a última (CMD)', c4.doenca?.id === 'cmd');

// --- Cenário 5: milho com MSV (estrias + nanismo + sementeira tardia)
const r5: TriagemResposta[] = [
  {questionId: 'q_sintoma', optionId: 'estrias_paralelas'},
  {questionId: 'q_posicao_lesoes', optionId: 'folhas_jovens_topo'},
  {questionId: 'q_altura_planta', optionId: 'nanismo'},
  {questionId: 'q_epoca_plantio', optionId: 'sementeira_tardia'},
  {questionId: 'q_restos_culturais', optionId: 'rotacao_leguminosas'},
];
const c5 = diagnosticarTriagem('milho', r5);
verificar('C5: deteta MSV', c5.doenca?.id === 'msv');
verificar('C5: índice de compatibilidade alto (>=0.75)', c5.confianca >= 0.75);

// --- Cenário 6: respostas com ids desconhecidos são ignoradas (sem crash)
const r6: TriagemResposta[] = [
  {questionId: 'pergunta_inexistente', optionId: 'x'},
  {questionId: 'q_manchas', optionId: 'mosaico_amarelo'},
  {questionId: 'q_forma_folha', optionId: 'distorcidas_enroladas'},
  {questionId: 'q_caule_goma', optionId: 'seiva_normal'},
  {questionId: 'q_vigor', optionId: 'pequena_definhada'},
  {questionId: 'q_origem_material', optionId: 'campo_doente'},
];
const c6 = diagnosticarTriagem('mandioca', r6);
verificar('C6: ids inválidos ignorados, resto funciona (CMD)', c6.doenca?.id === 'cmd');

console.log(falhas === 0 ? '\nTRIAGEM 100% OK' : `\n${falhas} VERIFICAÇÃO(ÕES) FALHARAM`);
if (falhas > 0) process.exit(1);
