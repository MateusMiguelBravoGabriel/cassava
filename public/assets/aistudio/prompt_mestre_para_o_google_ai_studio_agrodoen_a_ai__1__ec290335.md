Atue como um engenheiro de software sênior, especialista em visão computacional agrícola e aplicações offline-first.

Vou anexar os arquivos do meu projeto **AgroDoença** (os arquivos HTML/design do front-end, `agrodoen_a_design_system.md` e, opcionalmente, `agrodoenca.py`).

### Regras e Objetivos Principais:

1. **Preservar o Front-end & Construir o Restante do Zero:**

   * Mantenha rigorosamente intactos o design *Glassmorphism*, as telas existentes, a paleta de cores e os componentes definidos nos arquivos HTML e no `agrodoen_a_design_system.md`.

   * **NÃO crie tela de login ou cadastro** — o aplicativo deve abrir direto para o uso rápido no campo.

   * Construa o restante do zero (back-end, integração de visão computacional offline, pré-processamento de imagem e chat agronômico offline) conectando-se às telas existentes sem depender de partes quebradas do código antigo.

2. **Back-end Python Limpo (`agrodoenca.py`):**

   * Crie/estruture do zero um back-end Python leve (FastAPI ou Flask) com rotas bem organizadas para diagnóstico, clima/risco fitossanitário e histórico, CORS configurado e tratamento claro de erros.

   * Garanta que rode leve em máquina modesta e sirva de apoio para testes locais e deploy web, sem exigir que o usuário tenha internet no celular para usar as funções offline.

3. **Modo 100% Offline-First (Para APK Android via Capacitor + `www/`):**

   * Estruture o front-end (`index.html`) para funcionar **100% offline** dentro de um APK Android (`www/index.html`), usando:

     * **Inferência de Visão Computacional Offline (`onnxruntime-web`)** com dois modelos especializados em fotos reais de campo:

       * `modelo_mandioca.onnx` (classes `cbb`, `cbsd`, `cgm`, `cmd`, `healthy`, `unknown`, entrada `224x224`)

       * `modelo_milho.onnx` (classes de doenças/estado do milho em campo, entrada conforme `classes_campo.json`)

       * Carregamento dinâmico de `classes_campo.json` e fallback automático caso o modelo ONNX ainda não esteja na pasta durante um teste rápido.

     * **Pré-processamento de Foto de Campo (`prepararFotoCampo`):** Função em JavaScript com recorte central e ajuste de brilho/contraste no `Canvas` para lidar com fotos de baixa qualidade, sombra ou câmeras simples no campo.

     * **Chat Agronômico 100% Offline:** Módulo de chat integrado às telas existentes que lê `base_agronomica_offline.json` localmente e responde perguntas sobre sintomas, doenças, pragas e manejo sem precisar de internet nem de modelos LLM pesados.

4. **Gerar também `base_agronomica_offline.json`:**

   * Gere um JSON válido e rico com doenças, pragas e deficiências nutricionais das principais culturas (com foco especial em **Mandioca** e **Milho**, incluindo também Tomate, Batata, Café, Feijão e Banana), contendo `id`, `culturas`, `palavras_chave`, `titulo` e `resposta`.

### Formato de Entrega Esperado:

* Explique brevemente a arquitetura montada e como o front-end existente foi preservado sem telas de login/cadastro.

* Entregue o código completo e pronto para uso (sem deixar trechos vagos como `// resto do código aqui`), organizado de forma clara para que eu salve os arquivos (`agrodoenca.py`, `www/index.html` e `www/base_agronomica_offline.json`) facilmente no meu computador.