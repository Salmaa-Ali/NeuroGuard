from collections import Counter
from pathlib import Path
import random
import sys
import zipfile

import pydicom
from pydicom.errors import InvalidDicomError
import torch
import torch.nn as nn
from torch.utils.data import DataLoader, Dataset
from torchvision import transforms

sys.path.append(str(Path(__file__).resolve().parents[1]))

from app.dicom_processor import dicom_bytes_to_pil_image
from app.model import DEVICE, create_model

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / "data" / "dicom"
MODEL_DIR = ROOT / "models"
CHECKPOINT_PATH = MODEL_DIR / "resnet50_brain_tumor.pth"

MODEL_DIR.mkdir(exist_ok=True)

BATCH_SIZE = 16
EPOCHS = 15
FC_LR = 1e-4
BACKBONE_LR = 2e-5
VAL_RATIO = 0.2
SEED = 42

SKIP_NAMES = {".DS_Store", "ctkDICOM.sql", "ctkDICOMTagCache.sql"}


def _is_valid_mr_dicom_bytes(raw_bytes: bytes) -> tuple[bool, str, float]:
    try:
        ds = pydicom.dcmread(pydicom.filebase.DicomBytesIO(raw_bytes), force=False)
    except (InvalidDicomError, OSError, Exception):
        return False, "", 0.0

    modality = getattr(ds, "Modality", None)
    if modality is not None and str(modality).upper() != "MR":
        return False, "", 0.0
    if not hasattr(ds, "PixelData"):
        return False, "", 0.0

    series_uid = str(getattr(ds, "SeriesInstanceUID", "default"))
    loc = getattr(ds, "SliceLocation", None)
    if loc is None:
        loc = getattr(ds, "InstanceNumber", 0)
    try:
        sort_val = float(loc)
    except (TypeError, ValueError):
        sort_val = 0.0
    return True, series_uid, sort_val


def _collect_subject_dicoms(subject_dir: Path) -> list[bytes]:
    """
    Collect central 20%..80% MR DICOM slices per series from a subject folder (or .zip).
    """
    raw_items: list[bytes] = []
    if subject_dir.is_file() and subject_dir.suffix.lower() == ".zip":
        with zipfile.ZipFile(subject_dir) as zf:
            for info in zf.infolist():
                if info.is_dir():
                    continue
                if "__MACOSX" in info.filename or Path(info.filename).name in SKIP_NAMES:
                    continue
                raw_items.append(zf.read(info.filename))
    elif subject_dir.is_dir():
        for file_path in subject_dir.rglob("*"):
            if not file_path.is_file():
                continue
            if "__MACOSX" in file_path.parts or file_path.name in SKIP_NAMES:
                continue
            if file_path.suffix.lower() == ".zip":
                with zipfile.ZipFile(file_path) as zf:
                    for info in zf.infolist():
                        if info.is_dir() or "__MACOSX" in info.filename or Path(info.filename).name in SKIP_NAMES:
                            continue
                        raw_items.append(zf.read(info.filename))
            else:
                raw_items.append(file_path.read_bytes())

    by_series: dict[str, list[tuple[float, bytes]]] = {}
    for raw in raw_items:
        ok, series_uid, sort_val = _is_valid_mr_dicom_bytes(raw)
        if ok:
            by_series.setdefault(series_uid, []).append((sort_val, raw))

    selected: list[bytes] = []
    for series_slices in by_series.values():
        series_slices.sort(key=lambda item: item[0])
        n = len(series_slices)
        if n <= 5:
            chosen = series_slices
        else:
            start = int(n * 0.20)
            end = max(start + 1, int(n * 0.80))
            chosen = series_slices[start:end]
        selected.extend(raw for _, raw in chosen)
    return selected


class DicomSliceDataset(Dataset):
    def __init__(self, samples: list[tuple[bytes, int]], transform=None):
        self.samples = samples
        self.transform = transform

    def __len__(self):
        return len(self.samples)

    def __getitem__(self, idx):
        raw_bytes, label = self.samples[idx]
        image = dicom_bytes_to_pil_image(raw_bytes)
        if self.transform:
            image = self.transform(image)
        return image, label


def build_datasets(data_dir: Path):
    if not data_dir.exists():
        raise FileNotFoundError(
            f"Dataset folder not found: {data_dir}\n"
            "Create class folders inside backend/ml/data/dicom/ (e.g. primary_glioma, brain_metastasis, notumor)."
        )

    class_dirs = sorted([d for d in data_dir.iterdir() if d.is_dir()])
    if len(class_dirs) < 2:
        raise ValueError(
            f"Expected at least 2 class folders in {data_dir}, found: {[d.name for d in class_dirs]}"
        )

    classes = [d.name for d in class_dirs]
    rng = random.Random(SEED)
    train_samples: list[tuple[bytes, int]] = []
    val_samples: list[tuple[bytes, int]] = []

    for label_idx, class_dir in enumerate(class_dirs):
        subjects = sorted([p for p in class_dir.iterdir() if p.is_dir() or p.suffix.lower() == ".zip"])
        if not subjects:
            raise ValueError(f"No subject folders or .zip files found in {class_dir}")

        rng.shuffle(subjects)
        val_count = max(1, int(round(len(subjects) * VAL_RATIO))) if len(subjects) > 1 else 0
        val_subjects = subjects[:val_count]
        train_subjects = subjects[val_count:] if val_count < len(subjects) else subjects

        train_slices = []
        for sub in train_subjects:
            for raw in _collect_subject_dicoms(sub):
                train_slices.append((raw, label_idx))

        val_slices = []
        for sub in val_subjects:
            for raw in _collect_subject_dicoms(sub):
                val_slices.append((raw, label_idx))

        train_samples.extend(train_slices)
        val_samples.extend(val_slices)
        print(
            f"Class '{class_dir.name}': {len(train_subjects)} train subjects ({len(train_slices)} slices), "
            f"{len(val_subjects)} val subjects ({len(val_slices)} slices)"
        )

    return classes, train_samples, val_samples


def main():
    torch.manual_seed(SEED)
    print(f"Using device: {DEVICE}")
    classes, train_samples, val_samples = build_datasets(DATA_DIR)
    print("Classes:", classes)

    train_transform = transforms.Compose([
        transforms.Grayscale(num_output_channels=3),
        transforms.Resize((224, 224)),
        transforms.RandomHorizontalFlip(p=0.5),
        transforms.RandomRotation(degrees=10),
        transforms.RandomAffine(degrees=0, translate=(0.05, 0.05)),
        transforms.ToTensor(),
        transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
    ])

    val_transform = transforms.Compose([
        transforms.Grayscale(num_output_channels=3),
        transforms.Resize((224, 224)),
        transforms.ToTensor(),
        transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
    ])

    train_loader = DataLoader(
        DicomSliceDataset(train_samples, transform=train_transform),
        batch_size=BATCH_SIZE,
        shuffle=True,
        num_workers=0,
    )
    val_loader = DataLoader(
        DicomSliceDataset(val_samples, transform=val_transform),
        batch_size=BATCH_SIZE,
        shuffle=False,
        num_workers=0,
    )

    model = create_model(pretrained=True, num_classes=len(classes))

    # Freeze early layers, fine-tune layer4 + fc for clinical DICOM contrast & anatomy
    for param in model.parameters():
        param.requires_grad = False
    for param in model.layer4.parameters():
        param.requires_grad = True
    for param in model.fc.parameters():
        param.requires_grad = True

    counts = Counter(label for _, label in train_samples)
    total_train = sum(counts.values())
    class_weights = torch.tensor(
        [total_train / (len(classes) * max(1, counts[i])) for i in range(len(classes))],
        dtype=torch.float32,
        device=DEVICE,
    )
    criterion = nn.CrossEntropyLoss(weight=class_weights)

    optimizer = torch.optim.AdamW([
        {"params": model.layer4.parameters(), "lr": BACKBONE_LR},
        {"params": model.fc.parameters(), "lr": FC_LR},
    ], weight_decay=1e-4)
    scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=EPOCHS)

    best_val_acc = -1.0

    for epoch in range(EPOCHS):
        model.train()
        train_loss = 0.0
        for images, labels in train_loader:
            images = images.to(DEVICE)
            labels = labels.to(DEVICE)
            optimizer.zero_grad()
            outputs = model(images)
            loss = criterion(outputs, labels)
            loss.backward()
            optimizer.step()
            train_loss += loss.item()
        scheduler.step()

        model.eval()
        val_correct = 0
        val_total = 0
        with torch.inference_mode():
            for images, labels in val_loader:
                images = images.to(DEVICE)
                labels = labels.to(DEVICE)
                preds = model(images).argmax(dim=1)
                val_correct += int((preds == labels).sum().item())
                val_total += labels.size(0)

        val_acc = val_correct / max(1, val_total)
        avg_loss = train_loss / max(1, len(train_loader))
        print(f"Epoch {epoch + 1}/{EPOCHS} - Train Loss: {avg_loss:.4f} - Val Acc: {val_acc:.4f}")

        if val_acc >= best_val_acc:
            best_val_acc = val_acc
            torch.save({
                "model_state_dict": model.state_dict(),
                "classes": classes,
                "model_version": "resnet50-dicom-v2",
                "epoch": epoch + 1,
                "val_acc": round(val_acc, 4),
            }, CHECKPOINT_PATH)
            print(f"  -> Saved best checkpoint ({CHECKPOINT_PATH.name}, val_acc={val_acc:.4f})")

    print(f"Training finished. Best validation accuracy: {best_val_acc:.4f}")


if __name__ == "__main__":
    main()
