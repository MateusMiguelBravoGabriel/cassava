# Fase 5 — Treino dos modelos fitossanitários (ONNX)

Pipeline para re-treinar os classificadores de folhas (mandioca e milho) e exportar
modelos ONNX compatíveis com o app (entrada `[1, 3, 224, 224]` NCHW, float32, pixels 0–1).

## 1. Instalar dependências

```bash
cd training
pip install -r requirements.txt
```

## 2. Organizar o dataset de fotos

Uma pasta por classe, com o **mesmo id usado em `www/classes_campo.json`**:

```
datasets/
  mandioca/
    cbb/        # Bacteriose (CBB)
    cbsd/       # Estriado castanho (CBSD)
    cgm/        # Ácaro verde (CGM)
    cmd/        # Mosaico africano (CMD)
    healthy/    # Folhas saudáveis
  milho/
    cercosporiose/
    ferrugem_comum/
    queima_norte/
    healthy/
```

Recomendações por classe: **200+ fotos** variadas (luz, ângulo, variedades locais),
fotos só da folha, sem fotos duplicadas do mesmo campo no treino e na validação.
Fontes úteis: imagens do IITA/CGIAR, material do projeto de extensão e fotos recolhidas
pelo próprio app (os diagnósticos sincronizados podem ser usados após revisão
por um extensionista).

## 3. Treinar e exportar

```bash
python train_model.py --cultura mandioca --dataset datasets/mandioca --epocas 25
python train_model.py --cultura milho    --dataset datasets/milho    --epocas 25
```

O script:
- lê a ordem das classes diretamente de `www/classes_campo.json` (nunca muda sem atualizar lá também);
- faz transfer learning de MobileNetV3-Small (leve, corre bem com onnxruntime-web);
- equilibra classes desbalanceadas com pesos na loss;
- guarda o melhor modelo por acurácia de validação;
- exporta `modelo_<cultura>_novo.onnx` na raiz do repo.

## 4. Atualizar o app

1. Validar o modelo exportado no app: no ecrã de diagnóstico usar a opção de
   modelo personalizado (`loadCustomOnnxModel`) — o `visionEngine.ts` verifica
   automaticamente se a saída tem o número de classes esperado.
2. Se tudo estiver correto, substituir `public/modelo_mandioca.onnx` /
   `public/modelo_milho.onnx` pelo novo ficheiro.
3. Regenerar o build PWA (`bun run build`) — o service worker pré-cacheia os modelos.
