package com.neuroguard.hl7.service;

import ca.uhn.hl7v2.DefaultHapiContext;
import ca.uhn.hl7v2.HapiContext;
import ca.uhn.hl7v2.model.Message;
import ca.uhn.hl7v2.parser.PipeParser;
import ca.uhn.hl7v2.util.Terser;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;

@Service
public class MllpClientService {

    private static final byte START_BLOCK = 0x0B;
    private static final byte END_BLOCK_1 = 0x1C;
    private static final byte END_BLOCK_2 = 0x0D;

    private final String host;
    private final int port;
    private final int timeoutMs;
    private final PipeParser pipeParser;

    public record MllpResult(boolean acknowledged, String ackCode, String errorCode, String errorMessage) {
    }

    public MllpClientService(
            @Value("${neuroguard.hl7.emr-mllp-host:127.0.0.1}") String host,
            @Value("${neuroguard.hl7.emr-mllp-port:2575}") int port,
            @Value("${neuroguard.hl7.connect-timeout-ms:5000}") int timeoutMs
    ) {
        this.host = host;
        this.port = port;
        this.timeoutMs = timeoutMs;
        HapiContext context = new DefaultHapiContext();
        context.getParserConfiguration().setValidating(false);
        this.pipeParser = context.getPipeParser();
    }

    public MllpResult send(String er7Message) {
        try (Socket socket = new Socket()) {
            socket.connect(new InetSocketAddress(host, port), timeoutMs);
            socket.setSoTimeout(timeoutMs);

            OutputStream out = socket.getOutputStream();
            out.write(START_BLOCK);
            out.write(er7Message.getBytes(StandardCharsets.UTF_8));
            out.write(END_BLOCK_1);
            out.write(END_BLOCK_2);
            out.flush();

            String ackEr7 = readMllpFrame(socket.getInputStream());
            if (ackEr7 == null || ackEr7.isBlank()) {
                return new MllpResult(false, null, "EMPTY_ACK", "EMR closed connection without ACK");
            }

            Message ackMsg = pipeParser.parse(ackEr7);
            Terser terser = new Terser(ackMsg);
            String ackCode = terser.get("/MSA-1");
            String text = terser.get("/MSA-3");

            if ("AA".equalsIgnoreCase(ackCode)) {
                return new MllpResult(true, "AA", null, null);
            }
            return new MllpResult(false, ackCode, "EMR_" + ackCode, text != null ? text : "Rejected by EMR");
        } catch (Exception e) {
            return new MllpResult(false, null, "CONNECTION_ERROR", e.getMessage());
        }
    }

    private String readMllpFrame(InputStream in) throws Exception {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        int prev = -1;
        int curr;
        boolean started = false;
        while ((curr = in.read()) != -1) {
            if (!started) {
                if (curr == START_BLOCK) {
                    started = true;
                }
                continue;
            }
            if (prev == END_BLOCK_1 && curr == END_BLOCK_2) {
                byte[] bytes = buffer.toByteArray();
                return new String(bytes, 0, Math.max(0, bytes.length - 1), StandardCharsets.UTF_8);
            }
            buffer.write(curr);
            prev = curr;
        }
        return null;
    }
}