import asyncio
import logging
from hl7_handler import handle_hl7_message

logger = logging.getLogger("emr.mllp")

START_BLOCK = b"\x0b"
END_BLOCK = b"\x1c\x0d"


async def handle_client(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
    addr = writer.get_extra_info("peername")
    buffer = b""
    try:
        while True:
            chunk = await reader.read(4096)
            if not chunk:
                break
            buffer += chunk

            while START_BLOCK in buffer and END_BLOCK in buffer:
                start = buffer.index(START_BLOCK) + len(START_BLOCK)
                end = buffer.index(END_BLOCK, start)
                payload = buffer[start:end].decode("utf-8", errors="replace")
                buffer = buffer[end + len(END_BLOCK):]

                ack_er7 = handle_hl7_message(payload)
                logger.info("Processed MLLP message from %s", addr)
                writer.write(START_BLOCK + ack_er7.encode("utf-8") + END_BLOCK)
                await writer.drain()
    except Exception as exc:
        logger.exception("MLLP connection error from %s: %s", addr, exc)
    finally:
        writer.close()
        await writer.wait_closed()


async def start_mllp_server(host: str = "0.0.0.0", port: int = 2575) -> asyncio.Server:
    server = await asyncio.start_server(handle_client, host, port)
    logger.info("EMR MLLP server listening on %s:%d", host, port)
    return server