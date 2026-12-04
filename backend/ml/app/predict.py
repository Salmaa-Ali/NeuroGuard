
import io
from pathlib import Path

import torch
from PIL import Image
from torchvision import transforms

from app.model import load_trained_model, CLASSES, DEVICE

ROOT = Path(__file__).resolve().parents[1]
CHECKPOINT = ROOT / "models" / "resnet50_brain_tumor.pth"

model = None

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
    global model

    if model is None:
        if not CHECKPOINT.exists():
            raise RuntimeError("Trained model checkpoint not found.")

        model = load_trained_model(CHECKPOINT)

    return model


def predict_image(image_bytes: bytes):
    image = Image.open(io.BytesIO(image_bytes)).convert("RGB")
    tensor = transform(image).unsqueeze(0).to(DEVICE)

    network = get_model()

    with torch.inference_mode():
        logits = network(tensor)
        probabilities = torch.softmax(logits, dim=1)[0]

    index = int(torch.argmax(probabilities))

    return {
        "predictedClass": CLASSES[index].upper(),
        "confidence": round(float(probabilities[index]), 4),
        "classProbabilities": {
            name.upper(): round(float(probabilities[i]), 4)
            for i, name in enumerate(CLASSES)
        },
        "modelVersion": "resnet50-brain-mri-v1",
        "assistiveOnly": True,
        "requiresClinicianReview": True
    }
