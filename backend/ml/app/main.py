
from fastapi import FastAPI, UploadFile, File, HTTPException
from PIL import UnidentifiedImageError
from app.dicom_processor import process_dicom_files
from app.predict import predict_image

app = FastAPI(title="NeuroGuard CDSS-B")


@app.post("/internal/cdss/classify-image")
async def classify_image(file: UploadFile = File(...)):
    if file.content_type not in ("image/jpeg", "image/jpg", "image/png"):
        raise HTTPException(
            status_code=415,
            detail="Only JPEG and PNG test images are accepted."
        )

    try:
        image_bytes = await file.read()

        if not image_bytes or len(image_bytes) > 10 * 1024 * 1024:
            raise ValueError("Invalid image size.")

        return predict_image(image_bytes)

    except HTTPException:
        raise
    except (ValueError, UnidentifiedImageError) as error:
        raise HTTPException(
            status_code=422,
            detail=str(error)
        )
    except RuntimeError as error:
        raise HTTPException(
            status_code=503,
            detail=str(error)
        )


@app.get("/health")
def health_check():
    return {
        "status": "running",
        "service": "CDSS-B"
    }


@app.post("/internal/cdss/validate")
async def validate_mri(
    files: list[UploadFile] = File(...)
):
    uploaded_data = []

    try:
        for file in files:
            uploaded_data.append(await file.read())

        result = process_dicom_files(uploaded_data)

        return {
            "status": "VALID",
            "seriesUid": result["series_uid"],
            "numberOfSlices": result["number_of_slices"],
            "imageShape": result["image_shape"],
            "message": "DICOM validation and preprocessing completed."
        }

    except ValueError as error:
        raise HTTPException(
            status_code=422,
            detail=str(error)
        )

    except Exception:
        raise HTTPException(
            status_code=500,
            detail="MRI processing failed."
        )
