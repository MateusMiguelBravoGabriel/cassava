#!/usr/bin/env python3
"""Treino dos modelos fitossanitários (Fase 5) e exportação para ONNX.

Gera um modelo por cultura (mandioca / milho) compatível com o app:
- entrada [1, 3, 224, 224] (NCHW, float32, pixels 0-1)
- saída ordenada exatamente como as classes em www/classes_campo.json

Uso:
    pip install -r requirements.txt
    python train_model.py --cultura mandioca --dataset datasets/mandioca
    python train_model.py --cultura milho    --dataset datasets/milho

Estrutura esperada do dataset (uma pasta por classe, fotos das folhas):
    datasets/mandioca/cbb/IMG_001.jpg
    datasets/mandioca/cbsd/...
    datasets/mandioca/cgm/...
    datasets/mandioca/cmd/...
    datasets/mandioca/healthy/...
"""

import argparse
import json
import random
from pathlib import Path

import torch
import torch.nn as nn
from PIL import Image
from torch.utils.data import DataLoader, Dataset
from torchvision import models, transforms

RAIZ = Path(__file__).resolve().parent.parent
CLASSES_CAMPO = RAIZ / "www" / "classes_campo.json"

IMAGEM_TAMANHO = 224
LOTE = 32
EPOCAS = 25
TAXA_APRENDIZADO = 1e-3
SEMENTE = 42


def classes_da_cultura(cultura: str) -> list:
    """Ordem de classes lida do classes_campo.json — garante compatibilidade com o app.

    A pseudo-classe 'unknown' é mantida: o modelo ONNX deve ter saída com o mesmo
    número de classes de classes_campo.json (a pseudo-classe é treinada com fotos
    de outras culturas / folhas não relevantes).
    """
    config = json.loads(CLASSES_CAMPO.read_text(encoding="utf-8"))
    return [c["id"] for c in config["culturas"][cultura]["classes"]]


class DatasetFolhas(Dataset):
    """Dataset simples: pastas por classe com imagens das folhas."""

    def __init__(self, raiz_dataset: Path, classes: list, transform):
        self.amostras = []
        self.transform = transform
        for indice, classe in enumerate(classes):
            pasta = raiz_dataset / classe
            if not pasta.is_dir():
                print(f"Aviso: pasta de classe ausente: {pasta}")
                continue
            for ficheiro in sorted(pasta.iterdir()):
                if ficheiro.suffix.lower() in {".jpg", ".jpeg", ".png"}:
                    self.amostras.append((ficheiro, indice))

    def __len__(self):
        return len(self.amostras)

    def __getitem__(self, i):
        caminho, alvo = self.amostras[i]
        imagem = Image.open(caminho).convert("RGB")
        return self.transform(imagem), alvo


def dividir_treino_val(dataset: DatasetFolhas, frac_val: float = 0.2):
    """Divisão estratificada simples por classe para treino/validação."""
    por_classe = {}
    for idx, (_, alvo) in enumerate(dataset.amostras):
        por_classe.setdefault(alvo, []).append(idx)

    rng = random.Random(SEMENTE)
    treino, val = [], []
    for indices in por_classe.values():
        rng.shuffle(indices)
        corte = max(1, int(len(indices) * frac_val))
        val.extend(indices[:corte])
        treino.extend(indices[corte:])
    return treino, val


def main():
    parser = argparse.ArgumentParser(description="Treino fitossanitário + export ONNX")
    parser.add_argument("--cultura", required=True, choices=["mandioca", "milho"])
    parser.add_argument("--dataset", required=True, type=Path)
    parser.add_argument("--epocas", type=int, default=EPOCAS)
    parser.add_argument("--lote", type=int, default=LOTE)
    parser.add_argument("--congelar-caracteristicas", action="store_true",
                        help="Treina só a cabeça de classificação (rápido em CPU)")
    parser.add_argument("--descongelar", type=int, default=0, metavar="N",
                        help="Meio-termo: aquece a cabeça e depois treina os últimos N blocos da espinha dorsal")
    parser.add_argument("--workers", type=int, default=2, help="DataLoader workers (0 em ambientes com pouca memória)")
    parser.add_argument("--checkpoint", type=Path, default=None,
                        help="Ficheiro de checkpoint; permite retomar treinos interrompidos")
    parser.add_argument("--saida", type=Path, default=None, help="ONNX de destino")
    args = parser.parse_args()

    classes = classes_da_cultura(args.cultura)
    print(f"Classes de '{args.cultura}' (ordem do classes_campo.json): {classes}")

    transform_treino = transforms.Compose(
        [
            transforms.Resize((IMAGEM_TAMANHO + 32, IMAGEM_TAMANHO + 32)),
            transforms.RandomCrop(IMAGEM_TAMANHO),
            transforms.RandomHorizontalFlip(),
            transforms.RandomVerticalFlip(),
            transforms.ColorJitter(brightness=0.25, contrast=0.25, saturation=0.25),
            transforms.RandomRotation(20),
            transforms.ToTensor(),
        ]
    )
    transform_val = transforms.Compose(
        [transforms.Resize((IMAGEM_TAMANHO, IMAGEM_TAMANHO)), transforms.ToTensor()]
    )

    dataset = DatasetFolhas(args.dataset, classes, transform_treino)
    if len(dataset) == 0:
        raise SystemExit(f"Nenhuma imagem encontrada em {args.dataset} para classes {classes}")

    indices_treino, indices_val = dividir_treino_val(dataset)
    print(f"Amostras: {len(indices_treino)} treino / {len(indices_val)} validação")

    pesos = torch.ones(len(classes))
    contagens = [0] * len(classes)
    for _, alvo in dataset.amostras:
        contagens[alvo] += 1
    total = sum(contagens)
    for i, c in enumerate(contagens):
        if c > 0:
            pesos[i] = total / (len(classes) * c)

    loader_treino = DataLoader(
        torch.utils.data.Subset(dataset, indices_treino), batch_size=args.lote, shuffle=True,
        num_workers=args.workers
    )
    dataset_val = DatasetFolhas(args.dataset, classes, transform_val)
    loader_val = DataLoader(
        torch.utils.data.Subset(dataset_val, indices_val), batch_size=args.lote, shuffle=False,
        num_workers=args.workers
    )

    dispositivo = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    modelo = models.mobilenet_v3_small(weights=models.MobileNet_V3_Small_Weights.IMAGENET1K_V1)
    modelo.classifier[3] = nn.Linear(modelo.classifier[3].in_features, len(classes))
    if args.congelar_caracteristicas:
        for param in modelo.features.parameters():
            param.requires_grad = False
    modelo.to(dispositivo)

    criterio = nn.CrossEntropyLoss(weight=pesos.to(dispositivo))
    otimizador = torch.optim.AdamW(modelo.parameters(), lr=TAXA_APRENDIZADO)
    agenda = torch.optim.lr_scheduler.CosineAnnealingLR(otimizador, T_max=args.epocas)

    melhor_acuracia = 0.0
    melhor_estado = None
    epoca_inicial = 1
    descongelados = False

    # Retoma de checkpoint: úteis para treinos interrompidos (ex.: limites de tempo de sessão)
    caminho_ckpt = args.checkpoint or Path(f"/tmp/ckpt_{args.cultura}.pt")
    if caminho_ckpt.exists():
        ck = torch.load(caminho_ckpt, map_location="cpu", weights_only=False)
        modelo.load_state_dict(ck["estado"])
        otimizador.load_state_dict(ck["otimizador"])
        agenda.load_state_dict(ck["agenda"])
        melhor_acuracia = ck["melhor_acuracia"]
        melhor_estado = ck["melhor_estado"]
        epoca_inicial = ck["epoca"] + 1
        descongelados = ck["descongelados"]
        print(f"Retomado do checkpoint na época {epoca_inicial} (val_acc {melhor_acuracia:.3f})")

    # Meio-termo (--descongelar N): metade das épocas aquece só a cabeça,
    # depois liberta os últimos N blocos da espinha dorsal com LR reduzido
    epocas_cabeca = args.epocas // 2 if args.descongelar > 0 else args.epocas
    for epoca in range(epoca_inicial, args.epocas + 1):
        if args.descongelar > 0 and not descongelados and epoca > epocas_cabeca:
            for modulo in list(modelo.features.children())[-args.descongelar:]:
                for param in modulo.parameters():
                    param.requires_grad = True
            for grupo in otimizador.param_groups:
                grupo["lr"] = TAXA_APRENDIZADO / 5
            descongelados = True
            print(f"Espinha dorsal: últimos {args.descongelar} blocos libertados (LR {TAXA_APRENDIZADO/5})")
        modelo.train()
        perda_acum = 0.0
        for imagens, alvos in loader_treino:
            imagens, alvos = imagens.to(dispositivo), alvos.to(dispositivo)
            otimizador.zero_grad()
            saida = modelo(imagens)
            perda = criterio(saida, alvos)
            perda.backward()
            otimizador.step()
            perda_acum += perda.item() * imagens.size(0)
        agenda.step()

        modelo.eval()
        corretas, vistas = 0, 0
        with torch.no_grad():
            for imagens, alvos in loader_val:
                imagens, alvos = imagens.to(dispositivo), alvos.to(dispositivo)
                pred = modelo(imagens).argmax(dim=1)
                corretas += (pred == alvos).sum().item()
                vistas += alvos.size(0)
        acuracia = corretas / max(1, vistas)
        print(f"Época {epoca}/{args.epocas} — perda {perda_acum / max(1, len(indices_treino)):.4f} — val_acc {acuracia:.3f}")

        if acuracia >= melhor_acuracia:
            melhor_acuracia = acuracia
            melhor_estado = {k: v.cpu().clone() for k, v in modelo.state_dict().items()}
        if args.checkpoint or epoca < args.epocas:
            torch.save(
                {
                    "estado": modelo.state_dict(),
                    "otimizador": otimizador.state_dict(),
                    "agenda": agenda.state_dict(),
                    "melhor_acuracia": melhor_acuracia,
                    "melhor_estado": melhor_estado,
                    "epoca": epoca,
                    "descongelados": descongelados,
                },
                caminho_ckpt,
            )

    if melhor_estado is not None:
        modelo.load_state_dict(melhor_estado)
    modelo.to("cpu").eval()

    exemplo = torch.randn(1, 3, IMAGEM_TAMANHO, IMAGEM_TAMANHO)
    saida_onnx = args.saida or (RAIZ / f"modelo_{args.cultura}_novo.onnx")
    torch.onnx.export(
        modelo,
        exemplo,
        str(saida_onnx),
        input_names=["input"],
        output_names=["output"],
        opset_version=13,
        dynamic_axes={"input": {0: "lote"}},
    )
    # O exportador pode guardar os pesos num ficheiro externo (.data):
    # inline para o app carregar um único ficheiro ONNX
    import onnx

    modelo_onnx = onnx.load(str(saida_onnx), load_external_data=True)
    for init in modelo_onnx.graph.initializer:
        init.ClearField("data_location")
    onnx.save(modelo_onnx, str(saida_onnx))
    print(f"ONNX exportado: {saida_onnx} (val_acc {melhor_acuracia:.3f})")
    print(f"Ordem das classes (copiar para classes_campo.json se alterar): {classes}")


if __name__ == "__main__":
    main()
