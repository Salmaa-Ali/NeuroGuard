
import io
from pathlib import Path
import tempfile

import numpy as np
from PIL import Image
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

        # Read pixels with pydicom first. SimpleITK's DICOM reader can reject valid
        # single-instance files (notably compressed transfer syntaxes) even when
        # pydicom's configured pixel decoder can decode them.
        try:
            dataset = pydicom.dcmread(io.BytesIO(dicom_bytes), force=True)
            if not hasattr(dataset, "PixelData"):
                raise ValueError("DICOM file does not contain pixel data.")
            pixels = dataset.pixel_array.astype(np.float32)
            if pixels.ndim == 3 and pixels.shape[-1] not in (3, 4):
                pixels = pixels[pixels.shape[0] // 2]
            if pixels.ndim == 3 and pixels.shape[-1] in (3, 4):
                rgb = pixels[..., :3]
                # Filter RGB channels independently while retaining the source range.
                rgb_image = sitk.GetImageFromArray(rgb, isVector=True)
                if filter_name == "gaussian":
                    filtered = sitk.SmoothingRecursiveGaussian(rgb_image, 0.3 + normalized_strength * 2.2)
                elif filter_name == "median":
                    filtered = sitk.Median(rgb_image, [max(1, round(1 + normalized_strength * 2))] * 2)
                elif filter_name == "unsharp":
                    blur = sitk.SmoothingRecursiveGaussian(rgb_image, 0.4 + normalized_strength * 1.6)
                    filtered = sitk.Add(rgb_image, sitk.Cast(sitk.Multiply(sitk.Subtract(rgb_image, blur), 0.4 + normalized_strength * 1.6), rgb_image.GetPixelID()))
                else:
                    raise ValueError("Unsupported enhancement filter.")
                result = sitk.GetArrayFromImage(filtered)
                result = np.clip(result, 0, 255).astype(np.uint8) if result.max() <= 255 else _scale_enhanced(result, rgb)
                Image.fromarray(result, mode="RGB").save(png_path, format="PNG")
                return png_path.read_bytes()
            if pixels.ndim != 2:
                raise ValueError("Only 2D DICOM instances can be enhanced.")
            pixels = pixels * float(getattr(dataset, "RescaleSlope", 1) or 1) + float(getattr(dataset, "RescaleIntercept", 0) or 0)
            image = sitk.GetImageFromArray(pixels)
        except ValueError:
            raise
        except Exception as error:
            raise ValueError("Unreadable DICOM pixel data. Check that the transfer-syntax decoder is installed.") from error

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

        enhanced_array = sitk.GetArrayFromImage(enhanced)
        source_array = sitk.GetArrayFromImage(image)
        output = _scale_enhanced(enhanced_array, source_array)
        Image.fromarray(output, mode="L").save(png_path, format="PNG")
        return png_path.read_bytes()


def _scale_enhanced(enhanced: np.ndarray, source: np.ndarray) -> np.ndarray:
    """Use a shared source intensity window so filter changes remain visible."""
    low, high = np.percentile(source, [1, 99])
    if high <= low:
        high = low + 1
    return np.clip((enhanced - low) * (255.0 / (high - low)), 0, 255).astype(np.uint8)


def _first_number(value):
    if value is None:
        return None
    if isinstance(value, (list, tuple)):
        return float(value[0]) if value else None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _extract_2d_array_with_sitk(dicom_bytes: bytes) -> np.ndarray:
    with tempfile.TemporaryDirectory() as temp_dir:
        dicom_path = Path(temp_dir) / "slice.dcm"
        dicom_path.write_bytes(dicom_bytes)
        image = sitk.ReadImage(str(dicom_path))
        arr = sitk.GetArrayFromImage(image).astype(np.float32)
        if arr.ndim == 3:
            # SimpleITK returns (slices, H, W) or (H, W, channels)
            if arr.shape[2] in (3, 4) and arr.shape[0] > 4:
                return arr
            return arr[arr.shape[0] // 2]
        return arr


def dicom_bytes_to_pil_image(dicom_bytes: bytes) -> Image.Image:
    """
    Convert a single DICOM instance (2D or multi-frame) into a 2D RGB PIL Image
    suitable for 2D ResNet50 inference.
    """
    if not dicom_bytes:
        raise ValueError("DICOM file is empty.")

    try:
        dataset = pydicom.dcmread(io.BytesIO(dicom_bytes), force=True)
    except (InvalidDicomError, OSError) as error:
        raise ValueError("Unreadable DICOM file.") from error

    if not hasattr(dataset, "PixelData"):
        raise ValueError("DICOM file does not contain pixel data.")

    pixels = None
    try:
        pixels = dataset.pixel_array.astype(np.float32)
    except Exception:
        try:
            pixels = _extract_2d_array_with_sitk(dicom_bytes)
        except Exception as error:
            raise ValueError("Failed to decode DICOM pixel data.") from error

    # Handle RGB DICOMs directly
    if pixels.ndim == 3 and pixels.shape[-1] in (3, 4):
        rgb = pixels[..., :3]
        p_min, p_max = float(rgb.min()), float(rgb.max())
        if p_max <= p_min:
            raise ValueError("DICOM image has no usable intensity variation.")
        scaled = np.clip((rgb - p_min) / (p_max - p_min) * 255.0, 0, 255).astype(np.uint8)
        return Image.fromarray(scaled, mode="RGB")

    # Handle multi-frame 3D DICOMs by selecting the central frame
    if pixels.ndim == 3:
        pixels = pixels[pixels.shape[0] // 2]
    elif pixels.ndim != 2:
        raise ValueError(f"Unsupported DICOM pixel dimensions: {pixels.ndim}D.")

    if not np.isfinite(pixels).all():
        pixels = np.nan_to_num(pixels, nan=0.0, posinf=0.0, neginf=0.0)

    slope = float(getattr(dataset, "RescaleSlope", 1.0) or 1.0)
    intercept = float(getattr(dataset, "RescaleIntercept", 0.0) or 0.0)
    pixels = pixels * slope + intercept

    photometric = str(getattr(dataset, "PhotometricInterpretation", "")).upper()
    if photometric == "MONOCHROME1":
        pixels = float(pixels.max()) - pixels

    wc = _first_number(getattr(dataset, "WindowCenter", None))
    ww = _first_number(getattr(dataset, "WindowWidth", None))

    if wc is not None and ww is not None and ww > 1.0:
        low = wc - ww / 2.0
        high = wc + ww / 2.0
        windowed = np.clip(pixels, low, high)
    else:
        p1, p99 = np.percentile(pixels, [1, 99])
        if p99 > p1:
            windowed = np.clip(pixels, p1, p99)
        else:
            windowed = pixels

    w_min = float(windowed.min())
    w_max = float(windowed.max())
    if w_max <= w_min:
        raise ValueError("DICOM image has no usable intensity variation.")

    uint8_img = np.clip((windowed - w_min) / (w_max - w_min) * 255.0, 0, 255).astype(np.uint8)
    uint8_img = _crop_brain_foreground(uint8_img)
    return Image.fromarray(uint8_img, mode="L").convert("RGB")


def _crop_brain_foreground(uint8_img: np.ndarray) -> np.ndarray:
    """
    Crop away empty black background margins around the skull/brain so raw clinical
    DICOMs match the tight framing used in 2D MRI classification models.
    """
    if uint8_img.ndim != 2 or uint8_img.shape[0] < 32 or uint8_img.shape[1] < 32:
        return uint8_img

    mask = uint8_img > 12
    ys, xs = np.where(mask)
    if len(ys) < 100:
        return uint8_img

    y_min, y_max = int(ys.min()), int(ys.max())
    x_min, x_max = int(xs.min()), int(xs.max())

    h, w = uint8_img.shape
    pad_y = max(4, int((y_max - y_min) * 0.04))
    pad_x = max(4, int((x_max - x_min) * 0.04))

    y0 = max(0, y_min - pad_y)
    y1 = min(h, y_max + pad_y + 1)
    x0 = max(0, x_min - pad_x)
    x1 = min(w, x_max + pad_x + 1)

    cropped = uint8_img[y0:y1, x0:x1]
    return cropped if cropped.size > 0 else uint8_img


def _parse_slice_sort_key(dataset, fallback_index: int):
    slice_loc = _first_number(getattr(dataset, "SliceLocation", None))
    if slice_loc is not None:
        return (0, slice_loc, fallback_index)

    ipp = getattr(dataset, "ImagePositionPatient", None)
    if ipp is not None and len(ipp) >= 3:
        try:
            return (1, float(ipp[0]) + float(ipp[1]) + float(ipp[2]), fallback_index)
        except (TypeError, ValueError):
            pass

    inst_num = _first_number(getattr(dataset, "InstanceNumber", None))
    if inst_num is not None:
        return (2, inst_num, fallback_index)

    return (3, float(fallback_index), fallback_index)


def extract_sorted_dicom_slices(files: list[bytes]) -> list[dict]:
    """
    Parse and spatially sort DICOM slices for 2D slice-wise ML inference.
    """
    if not files:
        raise ValueError("No DICOM files were provided.")

    parsed = []
    for index, raw_bytes in enumerate(files):
        if not raw_bytes:
            continue
        try:
            dataset = pydicom.dcmread(io.BytesIO(raw_bytes), force=True)
        except (InvalidDicomError, OSError):
            continue

        modality = getattr(dataset, "Modality", None)
        if modality is not None and str(modality).upper() != "MR":
            continue

        if not hasattr(dataset, "PixelData"):
            continue

        try:
            pil_image = dicom_bytes_to_pil_image(raw_bytes)
        except ValueError:
            continue

        inst_num = _first_number(getattr(dataset, "InstanceNumber", None))
        parsed.append({
            "image": pil_image,
            "instance_number": int(inst_num) if inst_num is not None else index + 1,
            "series_uid": str(getattr(dataset, "SeriesInstanceUID", "")),
            "sort_key": _parse_slice_sort_key(dataset, index),
        })

    if not parsed:
        raise ValueError("No valid MR DICOM image slices were found.")

    parsed.sort(key=lambda item: item["sort_key"])
    return parsed
