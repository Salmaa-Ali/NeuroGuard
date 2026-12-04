
import torch
import torch.nn as nn
from torchvision import models

CLASSES = [
    "glioma",
    "meningioma",
    "notumor",
    "pituitary"
]

DEVICE = torch.device("cpu")


def create_model(pretrained=True):
    weights = (
        models.ResNet50_Weights.DEFAULT
        if pretrained else None
    )

    model = models.resnet50(weights=weights)

    model.fc = nn.Linear(
        model.fc.in_features,
        len(CLASSES)
    )

    return model.to(DEVICE)


def load_trained_model(checkpoint_path):
    model = create_model(pretrained=False)

    checkpoint = torch.load(
        checkpoint_path,
        map_location=DEVICE,
        weights_only=True
    )

    model.load_state_dict(checkpoint["model_state_dict"])
    model.eval()

    return model
