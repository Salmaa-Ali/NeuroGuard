package com.neuroguard.hl7.service;

import org.junit.jupiter.api.Test;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import static org.assertj.core.api.Assertions.assertThat;

class MllpClientServiceTest {

    private static final String SAMPLE_ADT =
            "MSH|^~\\&|NEUROGUARD|NEUROLOGY|EMR_SIMULATOR|HOSPITAL|20261209120000||ADT^A04|NG-1|P|2.5.1\r"
                    + "PID|1||NG-01007||Mohamed^Roqa";

    @Test
    void send_returnsAcknowledged_whenServerRepliesAA() throws Exception {
        String ack = "MSH|^~\\&|EMR_SIMULATOR|HOSPITAL|NEUROGUARD|NEUROLOGY|20261209120001||ACK^A04|ACK-1|P|2.5.1\r"
                + "MSA|AA|NG-1|Message accepted";

        try (ServerSocket server = new ServerSocket(0);
             ExecutorService exec = Executors.newSingleThreadExecutor()) {
            exec.submit(() -> respondWithMllp(server, ack));

            MllpClientService client = new MllpClientService("127.0.0.1", server.getLocalPort(), 2000);
            MllpClientService.MllpResult result = client.send(SAMPLE_ADT);

            assertThat(result.acknowledged()).isTrue();
            assertThat(result.ackCode()).isEqualTo("AA");
            assertThat(result.errorCode()).isNull();
        }
    }

    @Test
    void send_returnsFailed_whenServerRepliesAE() throws Exception {
        String nack = "MSH|^~\\&|EMR_SIMULATOR|HOSPITAL|NEUROGUARD|NEUROLOGY|20261209120001||ACK^A04|ACK-2|P|2.5.1\r"
                + "MSA|AE|NG-1|Invalid PID segment";

        try (ServerSocket server = new ServerSocket(0);
             ExecutorService exec = Executors.newSingleThreadExecutor()) {
            exec.submit(() -> respondWithMllp(server, nack));

            MllpClientService client = new MllpClientService("127.0.0.1", server.getLocalPort(), 2000);
            MllpClientService.MllpResult result = client.send(SAMPLE_ADT);

            assertThat(result.acknowledged()).isFalse();
            assertThat(result.ackCode()).isEqualTo("AE");
            assertThat(result.errorCode()).isEqualTo("EMR_AE");
            assertThat(result.errorMessage()).isEqualTo("Invalid PID segment");
        }
    }

    @Test
    void send_returnsConnectionError_whenPortIsClosed() throws Exception {
        int closedPort;
        try (ServerSocket temp = new ServerSocket(0)) {
            closedPort = temp.getLocalPort();
        }

        MllpClientService client = new MllpClientService("127.0.0.1", closedPort, 1000);
        MllpClientService.MllpResult result = client.send(SAMPLE_ADT);

        assertThat(result.acknowledged()).isFalse();
        assertThat(result.errorCode()).isEqualTo("CONNECTION_ERROR");
    }

    private void respondWithMllp(ServerSocket server, String ackEr7) {
        try (Socket socket = server.accept()) {
            InputStream in = socket.getInputStream();
            int prev = -1;
            int curr;
            while ((curr = in.read()) != -1) {
                if (prev == 0x1C && curr == 0x0D) break;
                prev = curr;
            }
            OutputStream out = socket.getOutputStream();
            out.write(0x0B);
            out.write(ackEr7.getBytes(StandardCharsets.UTF_8));
            out.write(0x1C);
            out.write(0x0D);
            out.flush();
        } catch (Exception ignored) {
        }
    }
}