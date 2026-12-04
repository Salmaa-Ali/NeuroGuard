
from pathlib import Path
import tempfile

import numpy as np
import pydicom
from pydicom.errors import InvalidDicomError


def process_dicom_files(files):
    """
    Validate a collection of uploaded DICOM files.
    Intended for public, de-identified test data.
    """

    if not files:
        raise ValueError("No DICOM files were provided.")

    slices = []

    with tempfile.TemporaryDirectory() as temp_dir:
        temp_path = Path(temp_dir)

        for index, uploaded_file in enumerate(files):
            file_path = temp_path / f"slice_{index}.dcm"
            file_path.write_bytes(uploaded_file)

            try:
                dataset = pydicom.dcmread(
                    str(file_path),
                    force=False
                )
            except (InvalidDicomError, OSError):
                continue

            if getattr(dataset, "Modality", None) != "MR":
                continue

            if not hasattr(dataset, "PixelData"):
                continue

            try:
                pixels = dataset.pixel_array.astype(np.float32)
            except Exception:
                continue

            if pixels.ndim != 2:
                continue

            if not np.isfinite(pixels).all():
                continue

            slices.append({
                "pixels": pixels,
                "instance_number": int(
                    getattr(dataset, "InstanceNumber", index)
                ),
                "series_uid": str(
                    getattr(dataset, "SeriesInstanceUID", "")
                ),
                "rows": int(dataset.Rows),
                "columns": int(dataset.Columns),
            })

    if not slices:
        raise ValueError(
            "No valid MR DICOM image slices were found."
        )

    series_uids = {item["series_uid"] for item in slices}

    if len(series_uids) != 1:
        raise ValueError(
            "Upload one DICOM series at a time."
        )

    slices.sort(key=lambda item: item["instance_number"])

    image_stack = np.stack(
        [item["pixels"] for item in slices]
    )

    image_min = float(image_stack.min())
    image_max = float(image_stack.max())

    if image_max <= image_min:
        raise ValueError("MRI image has no usable intensity variation.")

    normalized = (
        image_stack - image_min
    ) / (image_max - image_min)

    return {
        "series_uid": slices[0]["series_uid"],
        "number_of_slices": len(slices),
        "image_shape": list(normalized.shape),
        "normalized_images": normalized,
    }
