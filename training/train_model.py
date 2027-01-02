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
import csv
import datetime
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
# FASE 7: checkpoints e métricas ficam DENTRO do projeto (o /tmp apaga-se a
# reiniciar a máquina — em Windows e Linux — e os treinos perdiam o progresso)
PASTA_CHECKPOINTS = RAIZ / "training" / "checkpoints"
PASTA_RESULTADOS = RAIZ / "training" / "resultados"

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
    """Dataset simples: pastas por classe com imagens das folhas.

    FASE 7: classe de pasta em falta agora é ERRO FATAL (SystemExit), não um
    simples aviso — treinar sem uma das classes do classes_campo.json produz
    um modelo que o app não consegue usar (as saídas têm de casar com a ordem).
    """

    def __init__(self, raiz_dataset: Path, classes: list, transform,
                 falhar_se_faltar_classe: bool = True):
        self.amostras = []
        self.transform = transform
        pastas_em_falta = []
        for indice, classe in enumerate(classes):
            pasta = raiz_dataset / classe
            if not pasta.is_dir():
                if falhar_se_faltar_classe:
                    pastas_em_falta.append(str(pasta))
                continue
            for ficheiro in sorted(pasta.iterdir()):
                if ficheiro.suffix.lower() in {".jpg", ".jpeg", ".png"}:
                    self.amostras.append((ficheiro, indice))
        if pastas_em_falta and falhar_se_faltar_classe:
            raise SystemExit(
                "\nERRO FATAL — pastas de classes em falta em " + str(raiz_dataset) + ":\n"
                + "\n".join(f"  • {p}" for p in pastas_em_falta)
                + "\n\nCrie cada pasta com fotos dessa classe (mín. recomendado: 100 por classe)\n"
                "ou corrija o nome das pastas — têm de ser exatamente: " + ", ".join(classes)
            )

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

    # FASE 7: --congelar-caracteristicas e --descongelar são incompatíveis
    if args.congelar_caracteristicas and args.descongelar > 0:
        raise SystemExit(
            "ERRO FATAL — use --congelar-caracteristicas OU --descongelar N, não ambos:\n"
            "  • --congelar-caracteristicas: treina SÓ a cabeça, espinha dorsal congelada para sempre\n"
            "  • --descongelar N: aquece a cabeça e depois treina os últimos N blocos"
        )
    if args.descongelar < 0 or args.descongelar > 12:
        raise SystemExit("ERRO FATAL — --descongelar N deve estar entre 0 e 12 (blocos da MobileNetV3).")
    if args.descongelar > 0 and args.descongelar >= args.epocas:
        raise SystemExit(
            f"ERRO FATAL — --descongelar {args.descongelar} exige --epocas > {args.descongelar}\n"
            "(a primeira metade das épocas aquece só a cabeça; a segunda treina os blocos libertados)"
        )

    # FASE 7: reprodutibilidade — semente aplicada a tudo (random, torch)
    random.seed(SEMENTE)
    torch.manual_seed(SEMENTE)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(SEMENTE)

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
    # FASE 7 — BUG CORRIGIDO: antes, usar só --descongelar N (sem --congelar-caracteristicas)
    # deixava a espinha dorsal INTEIRA treinável desde a 1ª época, ou seja:
    #   (a) a fase de aquecimento da cabeça não existia na prática e
    #   (b) o passo de "libertar N blocos" era inútil — já estavam libertos.
    # Agora, --descongelar N congela automaticamente a espinha dorsal e liberta
    # os últimos N blocos só depois do aquecimento, como o nome promete.
    if args.congelar_caracteristicas or args.descongelar > 0:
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
    # FASE 7: predefinição agora na pasta do projeto (o /tmp é apagado a cada reinício)
    PASTA_CHECKPOINTS.mkdir(parents=True, exist_ok=True)
    caminho_ckpt = args.checkpoint or PASTA_CHECKPOINTS / f"ckpt_{args.cultura}.pt"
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

    # ------------------------------------------------------------------
    # FASE 7: métricas detalhadas do MELHOR modelo sobre a validação
    # (acurácia, precisão, revocação, F1 por classe, macro-F1 e matriz de
    # confusão) — guardadas em JSON e CSV na pasta training/resultados.
    # Antes só existia a val_acc, que esconde classes fracas.
    # ------------------------------------------------------------------
    def avaliar_detalhada():
        vp, fp, fn = [0] * len(classes), [0] * len(classes), [0] * len(classes)
        matriz = [[0] * len(classes) for _ in classes]
        corretas, vistas = 0, 0
        with torch.no_grad():
            for imagens, alvos in loader_val:
                pred = modelo(imagens).argmax(dim=1)
                for p, a in zip(pred.tolist(), alvos.tolist()):
                    matriz[a][p] += 1
                    if p == a:
                        vp[a] += 1
                    else:
                        fp[p] += 1
                        fn[a] += 1
                    corretas += p == a
                    vistas += 1
        por_classe = {}
        for i, c in enumerate(classes):
            precisao = vp[i] / max(1, vp[i] + fp[i])
            revocacao = vp[i] / max(1, vp[i] + fn[i])
            f1 = (2 * precisao * revocacao / max(1e-9, precisao + revocacao)) if (precisao + revocacao) > 0 else 0.0
            por_classe[c] = {
                "precisao": round(precisao, 4),
                "revocacao": round(revocacao, 4),
                "f1": round(f1, 4),
                "amostras_val": vp[i] + fn[i],
            }
        macro_f1 = round(sum(m["f1"] for m in por_classe.values()) / len(classes), 4)
        return {
            "acuracia": round(corretas / max(1, vistas), 4),
            "macro_f1": macro_f1,
            "por_classe": por_classe,
            "matriz_confusao": {"ordem": classes, "valores": matriz},
        }

    metricas = avaliar_detalhada()
    PASTA_RESULTADOS.mkdir(parents=True, exist_ok=True)
    base_resultado = PASTA_RESULTADOS / f"{args.cultura}_metricas"

    registo = {
        "agrodoenca_treino": 1,
        "data": datetime.datetime.now().isoformat(timespec="seconds"),
        "config": {
            "cultura": args.cultura,
            "epocas": args.epocas,
            "lote": args.lote,
            "descongelar_blocos": args.descongelar,
            "congelar_caracteristicas": args.congelar_caracteristicas,
            "taxa_aprendizado": TAXA_APRENDIZADO,
            "semente": SEMENTE,
            "frac_val": 0.2,
            "tamanho_imagem": IMAGEM_TAMANHO,
            "dataset": str(args.dataset),
            "dispositivo": "cuda" if torch.cuda.is_available() else "cpu",
            "workers": args.workers,
        },
        "resultados": metricas,
        "ordem_classes": classes,
        "onnx_exportado": str(saida_onnx := args.saida or (RAIZ / f"modelo_{args.cultura}_novo.onnx")),
    }
    (base_resultado.with_suffix(".json")).write_text(
        json.dumps(registo, indent=2, ensure_ascii=False), encoding="utf-8"
    )
    with (base_resultado.with_suffix(".csv")).open("w", newline="", encoding="utf-8-sig") as f:
        escritor = csv.writer(f)
        escritor.writerow(["classe", "precisao", "revocacao", "f1", "amostras_val"])
        for c, m in metricas["por_classe"].items():
            escritor.writerow([c, m["precisao"], m["revocacao"], m["f1"], m["amostras_val"]])
        escritor.writerow([])
        escritor.writerow(["MACRO-F1", metricas["macro_f1"]])
        escritor.writerow(["ACURACIA", metricas["acuracia"]])
    print(f"\nMétricas guardadas: {base_resultado}.json e .csv")
    print(f"Acurácia {metricas['acuracia']:.3f} · macro-F1 {metricas['macro_f1']:.3f}")
    fracos = [c for c, m in metricas["por_classe"].items() if m["f1"] < 0.5]
    if fracos:
        print(f"ATENÇÃO — classes com F1 < 0.5: {', '.join(fracos)} (adicionar mais fotos dessas classes)")

    exemplo = torch.randn(1, 3, IMAGEM_TAMANHO, IMAGEM_TAMANHO)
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
