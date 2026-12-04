
from pathlib import Path
import torch
import torch.nn as nn
from torch.utils.data import DataLoader
from torchvision import datasets, transforms

import sys
sys.path.append(str(Path(__file__).resolve().parents[1]))

from app.model import create_model, DEVICE

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data" / "kaggle"
MODEL_DIR = ROOT / "models"

MODEL_DIR.mkdir(exist_ok=True)

BATCH_SIZE = 4
EPOCHS = 5
LEARNING_RATE = 0.0001

transform = transforms.Compose([
    transforms.Grayscale(num_output_channels=3),
    transforms.Resize((224, 224)),
    transforms.ToTensor(),
    transforms.Normalize(
        mean=[0.485, 0.456, 0.406],
        std=[0.229, 0.224, 0.225]
    )
])

train_dataset = datasets.ImageFolder(
    DATA / "Training",
    transform=transform
)

test_dataset = datasets.ImageFolder(
    DATA / "Testing",
    transform=transform
)

print("Classes:", train_dataset.classes)
print("Training images:", len(train_dataset))
print("Testing images:", len(test_dataset))

if train_dataset.classes != [
    "glioma", "meningioma", "notumor", "pituitary"
]:
    raise ValueError(
        "Unexpected class folders. Check dataset folder names."
    )

train_loader = DataLoader(
    train_dataset,
    batch_size=BATCH_SIZE,
    shuffle=True,
    num_workers=0
)

test_loader = DataLoader(
    test_dataset,
    batch_size=BATCH_SIZE,
    shuffle=False,
    num_workers=0
)

model = create_model(pretrained=True)

# Freeze the pretrained feature extractor initially.
for parameter in model.parameters():
    parameter.requires_grad = False

for parameter in model.fc.parameters():
    parameter.requires_grad = True

criterion = nn.CrossEntropyLoss()

optimizer = torch.optim.Adam(
    model.fc.parameters(),
    lr=LEARNING_RATE
)

for epoch in range(EPOCHS):
    model.train()
    total_loss = 0.0

    for images, labels in train_loader:
        images = images.to(DEVICE)
        labels = labels.to(DEVICE)

        optimizer.zero_grad()

        outputs = model(images)
        loss = criterion(outputs, labels)

        loss.backward()
        optimizer.step()

        total_loss += loss.item()

    average_loss = total_loss / len(train_loader)

    print(
        f"Epoch {epoch + 1}/{EPOCHS} "
        f"- Loss: {average_loss:.4f}"
    )

    checkpoint = {
        "model_state_dict": model.state_dict(),
        "classes": train_dataset.classes,
        "epoch": epoch + 1
    }

    torch.save(
        checkpoint,
        MODEL_DIR / "resnet50_brain_tumor.pth"
    )

print("Training finished.")
