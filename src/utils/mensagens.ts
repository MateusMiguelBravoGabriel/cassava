// Mensagens de erro amigáveis (Fase 3)
// O browser produz erros técnicos em inglês quando o fetch falha (erro de rede
// do próprio navegador). Esses textos NUNCA
// podem chegar ao agricultor — aqui traduzimos para português simples.

export function mensagemAmigavel(erro: unknown): string {
  const bruto = erro instanceof Error ? erro.message : String(erro ?? '');
  const baixo = bruto.toLowerCase();

  if (baixo.includes('failed to fetch') || baixo.includes('networkerror') || baixo.includes('network request failed')) {
    return 'Sem conexão. Os diagnósticos ficam guardados no telefone e são enviados quando houver internet.';
  }
  // Mensagens já amigáveis produzidas pela própria app (ex.: servidor não configurado)
  if (baixo.includes('guardados no telefone') || baixo.includes('sem internet')) {
    return bruto;
  }
  if (baixo.includes('timeout') || baixo.includes('aborted')) {
    return 'A ligação demorou demasiado. Tente novamente quando tiver melhor sinal.';
  }
  if (baixo.includes('500') || baixo.includes('502') || baixo.includes('503')) {
    return 'O servidor está temporariamente indisponível. Tente mais tarde.';
  }

  // Qualquer outra mensagem técnica fica substituída por um texto genérico em português
  return 'Ocorreu um problema inesperado. Tente novamente.';
}
