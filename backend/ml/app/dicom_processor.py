
from pathlib import Path
import tempfile

import numpy as np
import pydicom
import SimpleITK as sitk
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


def enhance_dicom_bytes(dicom_bytes: bytes, filter_name: str, strength: float) -> bytes:
    """Apply a transient SimpleITK filter to one DICOM instance."""
    if not dicom_bytes:
        raise ValueError("DICOM file is empty.")

    normalized_strength = min(1.0, max(0.0, float(strength)))

    with tempfile.TemporaryDirectory() as temp_dir:
        dicom_path = Path(temp_dir) / "source.dcm"
        png_path = Path(temp_dir) / "enhanced.png"
        dicom_path.write_bytes(dicom_bytes)

        try:
            image = sitk.ReadImage(str(dicom_path))
        except Exception as error:
            raise ValueError("Unreadable DICOM file") from error

        if filter_name == "gaussian":
            sigma = 0.25 + normalized_strength * 2.75
            enhanced = sitk.SmoothingRecursiveGaussian(image, sigma)
        elif filter_name == "median":
            radius = max(1, round(1 + normalized_strength * 3))
            enhanced = sitk.Median(image, [radius, radius])
        elif filter_name == "unsharp":
            sigma = 0.35 + normalized_strength * 1.65
            blurred = sitk.SmoothingRecursiveGaussian(image, sigma)
            detail = sitk.Subtract(image, blurred)
            alpha = 0.25 + normalized_strength * 2.25
            enhanced = sitk.Add(image, sitk.Cast(sitk.Multiply(detail, alpha), image.GetPixelID()))
        else:
            raise ValueError("Unsupported enhancement filter.")

        enhanced = sitk.RescaleIntensity(enhanced, 0, 255)
        enhanced = sitk.Cast(enhanced, sitk.sitkUInt8)
        sitk.WriteImage(enhanced, str(png_path))
        return png_path.read_bytes()
