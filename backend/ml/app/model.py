import torch
import torch.nn as nn
from torchvision import models

DEFAULT_CLASSES = [
    "glioma",
    "meningioma",
    "notumor",
    "pituitary",
]

DEVICE = torch.device("cuda" if torch.cuda.is_available() else "cpu")


def create_model(pretrained: bool = True, num_classes: int = len(DEFAULT_CLASSES)):
    weights = models.ResNet50_Weights.DEFAULT if pretrained else None
    model = models.resnet50(weights=weights)
    model.fc = nn.Linear(model.fc.in_features, num_classes)
    return model.to(DEVICE)


def load_trained_model(checkpoint_path):
    checkpoint = torch.load(
        checkpoint_path,
        map_location=DEVICE,
        weights_only=True,
    )

    classes = list(checkpoint.get("classes") or DEFAULT_CLASSES)
    model_version = str(checkpoint.get("model_version") or "resnet50-brain-mri-v1")

    model = create_model(pretrained=False, num_classes=len(classes))
    model.load_state_dict(checkpoint["model_state_dict"])
    model.eval()

    return model, classes, model_version
