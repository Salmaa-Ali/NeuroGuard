package com.neuroguard.hl7.service;

import com.neuroguard.hl7.dto.EmrPatientRecordResponse;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class EmrReadbackServiceTest {

    @Mock
    private Hl7DispatchService hl7DispatchService;

    private HttpServer server;
    private EmrReadbackService readbackService;
    private final AtomicInteger calls = new AtomicInteger();

    @BeforeEach
    void setUp() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/emr/patients/NG-01014", exchange -> {
            int attempt = calls.incrementAndGet();
            if (attempt == 1) {
                byte[] body = "{\"detail\":\"Patient NG-01014 not found in EMR\"}".getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().set("Content-Type", "application/json");
                exchange.sendResponseHeaders(404, body.length);
                try (OutputStream os = exchange.getResponseBody()) {
                    os.write(body);
                }
            } else {
                byte[] body = """
                        {"patientNumber":"NG-01014","fullName":"Sozy Mohamed","dateOfBirth":"19980101","phone":"","patientClass":"O","updatedAt":"2026-12-16","appointments":[],"orders":[],"reports":[]}
                        """.getBytes(StandardCharsets.UTF_8);
                exchange.getResponseHeaders().set("Content-Type", "application/json");
                exchange.sendResponseHeaders(200, body.length);
                try (OutputStream os = exchange.getResponseBody()) {
                    os.write(body);
                }
            }
        });
        server.start();
        readbackService = new EmrReadbackService(
                "http://127.0.0.1:" + server.getAddress().getPort(),
                hl7DispatchService
        );
    }

    @AfterEach
    void tearDown() {
        if (server != null) {
            server.stop(0);
        }
    }

    @Test
    void getPatientRecord_syncsPatientOn404AndRetriesFetch() {
        when(hl7DispatchService.syncPatientToEmr("NG-01014")).thenReturn(true);

        EmrPatientRecordResponse response = readbackService.getPatientRecord("NG-01014");

        assertThat(response.patientNumber()).isEqualTo("NG-01014");
        assertThat(response.fullName()).isEqualTo("Sozy Mohamed");
        verify(hl7DispatchService).syncPatientToEmr("NG-01014");
    }
}
