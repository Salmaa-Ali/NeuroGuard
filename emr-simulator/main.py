from contextlib import asynccontextmanager
import logging
import os
from fastapi import FastAPI, HTTPException

import database
from mllp_server import start_mllp_server

logging.basicConfig(level=logging.INFO)
MLLP_HOST = os.getenv("EMR_MLLP_HOST", "0.0.0.0")
MLLP_PORT = int(os.getenv("EMR_MLLP_PORT", "2575"))


@asynccontextmanager
async def lifespan(app: FastAPI):
    database.init_db()
    mllp_server = await start_mllp_server(MLLP_HOST, MLLP_PORT)
    try:
        yield
    finally:
        mllp_server.close()
        await mllp_server.wait_closed()


app = FastAPI(title="NeuroGuard EMR Simulator", version="1.0.0", lifespan=lifespan)


@app.get("/health")
def health():
    return {"status": "ok", "mllpPort": MLLP_PORT}


@app.get("/emr/patients/{patient_number}")
def get_patient(patient_number: str):
    record = database.get_patient_record(patient_number)
    if record is None:
        raise HTTPException(status_code=404, detail=f"Patient {patient_number} not found in EMR")
    return record