import io
from pathlib import Path

import torch
from PIL import Image
from torchvision import transforms

from app.dicom_processor import dicom_bytes_to_pil_image, extract_sorted_dicom_slices
from app.model import DEFAULT_CLASSES, DEVICE, load_trained_model

ROOT = Path(__file__).resolve().parents[1]
CHECKPOINT = ROOT / "models" / "resnet50_brain_tumor.pth"

model = None
loaded_classes = list(DEFAULT_CLASSES)
loaded_model_version = "resnet50-brain-mri-v1"

transform = transforms.Compose([
    transforms.Grayscale(num_output_channels=3),
    transforms.Resize((224, 224)),
    transforms.ToTensor(),
    transforms.Normalize(
        mean=[0.485, 0.456, 0.406],
        std=[0.229, 0.224, 0.225]
    )
])


def get_model():
    global model, loaded_classes, loaded_model_version

    if model is None:
        if not CHECKPOINT.exists():
            raise RuntimeError("Trained model checkpoint not found.")

        model, loaded_classes, loaded_model_version = load_trained_model(CHECKPOINT)

    return model, loaded_classes, loaded_model_version


def _predict_probabilities(image: Image.Image) -> tuple[torch.Tensor, list[str], str]:
    rgb_image = image.convert("RGB")
    tensor = transform(rgb_image).unsqueeze(0).to(DEVICE)

    network, classes, model_version = get_model()

    with torch.inference_mode():
        logits = network(tensor)
        return torch.softmax(logits, dim=1)[0].cpu(), classes, model_version


def predict_pil_image(image: Image.Image, extra: dict | None = None):
    probabilities, classes, model_version = _predict_probabilities(image)
    index = int(torch.argmax(probabilities))

    result = {
        "predictedClass": classes[index].upper(),
        "confidence": round(float(probabilities[index]), 4),
        "classProbabilities": {
            name.upper(): round(float(probabilities[i]), 4)
            for i, name in enumerate(classes)
        },
        "modelVersion": model_version,
        "assistiveOnly": True,
        "requiresClinicianReview": True
    }
    if extra:
        result.update(extra)
    return result


def predict_image(image_bytes: bytes):
    image = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    return predict_pil_image(image, {"inputMode": "IMAGE_2D"})


def predict_dicom_slice(dicom_bytes: bytes):
    image = dicom_bytes_to_pil_image(dicom_bytes)
    return predict_pil_image(image, {
        "inputMode": "DICOM_SLICE",
        "slicesEvaluated": 1,
        "totalSlices": 1,
    })


def predict_dicom_series(dicom_bytes_list: list[bytes]):
    slices = extract_sorted_dicom_slices(dicom_bytes_list)
    total = len(slices)

    if total == 1:
        return predict_pil_image(slices[0]["image"], {
            "inputMode": "DICOM_SLICE",
            "slicesEvaluated": 1,
            "totalSlices": 1,
            "bestSliceInstanceNumber": slices[0]["instance_number"],
        })

    # Sample up to 11 evenly spaced central slices (20%..80%) to capture focal lesions
    if total <= 11:
        selected_indices = list(range(total))
    else:
        start = max(0, int(total * 0.20))
        end = min(total - 1, int(total * 0.80))
        if end <= start:
            start, end = 0, total - 1
        step_count = min(11, end - start + 1)
        selected_indices = sorted({
            round(start + i * (end - start) / max(1, step_count - 1))
            for i in range(step_count)
        })

    _, classes, model_version = get_model()
    notumor_idx = next(
        (i for i, c in enumerate(classes) if c.lower() == "notumor"),
        None,
    )

    probs_sum = torch.zeros(len(classes), dtype=torch.float32)
    best_slice = None
    best_score = -1.0
    tumour_slice_probs: list[torch.Tensor] = []

    for idx in selected_indices:
        item = slices[idx]
        probs, _, _ = _predict_probabilities(item["image"])
        probs_sum += probs

        top_idx = int(torch.argmax(probs))
        if notumor_idx is not None:
            score = float(1.0 - probs[notumor_idx])
            if top_idx != notumor_idx:
                tumour_slice_probs.append(probs)
        else:
            score = float(probs[top_idx])

        if score > best_score:
            best_score = score
            best_slice = {
                "instanceNumber": item["instance_number"],
                "sliceIndex": idx,
                "predictedClass": classes[top_idx].upper(),
                "confidence": round(float(probs[top_idx]), 4),
            }

    if notumor_idx is not None and (
        len(tumour_slice_probs) >= 2
        or (len(tumour_slice_probs) == 1 and len(selected_indices) <= 3)
    ):
        agg_probs = torch.stack(tumour_slice_probs).mean(dim=0)
    else:
        agg_probs = probs_sum / len(selected_indices)

    top_index = int(torch.argmax(agg_probs))

    return {
        "predictedClass": classes[top_index].upper(),
        "confidence": round(float(agg_probs[top_index]), 4),
        "classProbabilities": {
            name.upper(): round(float(agg_probs[i]), 4)
            for i, name in enumerate(classes)
        },
        "modelVersion": model_version,
        "assistiveOnly": True,
        "requiresClinicianReview": True,
        "inputMode": "DICOM_SERIES",
        "slicesEvaluated": len(selected_indices),
        "totalSlices": total,
        "bestSlice": best_slice,
    }
