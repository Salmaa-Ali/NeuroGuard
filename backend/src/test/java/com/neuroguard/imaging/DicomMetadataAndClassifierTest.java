package com.neuroguard.imaging;

import com.neuroguard.common.ResourceNotFoundException;
import com.neuroguard.imaging.service.DicomMetadataExtractor;
import com.neuroguard.imaging.service.DicomSequenceClassifier;
import com.neuroguard.imaging.service.DicomStorageService;
import org.dcm4che3.data.Attributes;
import org.dcm4che3.data.Tag;
import org.dcm4che3.data.UID;
import org.dcm4che3.data.VR;
import org.dcm4che3.io.DicomOutputStream;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.ByteArrayOutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class DicomMetadataAndClassifierTest {

    @Test
    void classifiesBrainMriSequences() {
        assertEquals("T1", DicomSequenceClassifier.classify("Axial T1 SE", null, null, null, null, 500.0, 12.0));
        assertEquals("T1+C", DicomSequenceClassifier.classify("Ax T1 Post Contrast", null, null, null, "Gadovist", 500.0, 12.0));
        assertEquals("T1+C", DicomSequenceClassifier.classify("C+ T1W", null, null, null, null, 500.0, 12.0));
        assertEquals("T1+C", DicomSequenceClassifier.classify("C+T1W", null, null, null, "NONE", 500.0, 12.0));
        assertEquals("T2", DicomSequenceClassifier.classify("Sagittal T2 TSE", null, null, null, null, 4000.0, 95.0));
        assertEquals("T2", DicomSequenceClassifier.classify("t2_tse_tra_p2", "*tse2d1_15", "SE", "PFP\\SAT1", null, 4000.0, 95.0));
        assertEquals("T2", DicomSequenceClassifier.classify("T2_TSE_SAT1", null, null, null, null, 4000.0, 95.0));
        assertEquals("FLAIR", DicomSequenceClassifier.classify("Axial T2 FLAIR", null, null, null, null, 9000.0, 110.0));
        assertEquals("DWI", DicomSequenceClassifier.classify("Ax DWI b1000", null, null, null, null, 4500.0, 85.0));
    }

    @Test
    void extractsMetadataAndStoresOnDisk(@TempDir Path tempDir) throws Exception {
        Attributes attrs = new Attributes();
        attrs.setString(Tag.StudyInstanceUID, VR.UI, "1.2.3.4.5");
        attrs.setString(Tag.SeriesInstanceUID, VR.UI, "1.2.3.4.5.1");
        attrs.setString(Tag.SOPInstanceUID, VR.UI, "1.2.3.4.5.1.1");
        attrs.setString(Tag.SOPClassUID, VR.UI, UID.MRImageStorage);
        attrs.setString(Tag.Modality, VR.CS, "MR");
        attrs.setString(Tag.PatientID, VR.LO, "PAT-2026-0001");
        attrs.setString(Tag.AccessionNumber, VR.SH, "ACC-2026-000001");
        attrs.setString(Tag.SeriesDescription, VR.LO, "Axial T2 FLAIR");
        attrs.setInt(Tag.SeriesNumber, VR.IS, 3);
        attrs.setInt(Tag.InstanceNumber, VR.IS, 7);
        attrs.setDouble(Tag.SliceThickness, VR.DS, 2.0);
        attrs.setDouble(Tag.RepetitionTime, VR.DS, 9000.0);
        attrs.setDouble(Tag.EchoTime, VR.DS, 115.0);

        Attributes fmi = attrs.createFileMetaInformation(UID.ExplicitVRLittleEndian);
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        try (DicomOutputStream dos = new DicomOutputStream(baos, UID.ExplicitVRLittleEndian)) {
            dos.writeDataset(fmi, attrs);
        }
        byte[] bytes = baos.toByteArray();

        DicomMetadataExtractor extractor = new DicomMetadataExtractor();
        var meta = extractor.extract(bytes);
        assertEquals("1.2.3.4.5", meta.studyInstanceUid());
        assertEquals("1.2.3.4.5.1", meta.seriesInstanceUid());
        assertEquals("1.2.3.4.5.1.1", meta.sopInstanceUid());
        assertEquals("MR", meta.modality());
        assertEquals("PAT-2026-0001", meta.dicomPatientId());
        assertEquals("ACC-2026-000001", meta.accessionNumber());
        assertEquals("FLAIR", meta.sequenceType());
        assertEquals(2.0, meta.sliceThickness());
        assertEquals(9000.0, meta.repetitionTime());
        assertEquals(115.0, meta.echoTime());

        DicomStorageService storage = new DicomStorageService(tempDir.toString());
        String relPath = storage.store(meta.studyInstanceUid(), meta.seriesInstanceUid(), meta.sopInstanceUid(), bytes);
        assertTrue(relPath.endsWith(".dcm"));
        byte[] loaded = storage.loadAsResource(relPath).getInputStream().readAllBytes();
        assertArrayEquals(bytes, loaded);
    }

    @Test
    void rejectsInvalidDicomBytes() {
        DicomMetadataExtractor extractor = new DicomMetadataExtractor();
        assertThrows(Exception.class, () -> extractor.extract("not a dicom file".getBytes()));
    }

    @Test
    void reportsMissingLocalDicomFile() {
        DicomStorageService storage = new DicomStorageService("missing-dicom-files");

        ResourceNotFoundException exception = assertThrows(
                ResourceNotFoundException.class,
                () -> storage.loadAsResource("study/series/instance.dcm"));

        assertTrue(exception.getMessage().contains("Re-upload the study on this machine"));
    }

    @Test
    void extractsRealMotumDatasetSeries() throws Exception {
        Path sub1 = Path.of("C:/Users/salma/Desktop/Senior-Year/HIS/MOTUM_Dataset/DICOM/sub-0001");
        Assumptions.assumeTrue(Files.isDirectory(sub1), "MOTUM_Dataset not present locally");

        DicomMetadataExtractor extractor = new DicomMetadataExtractor();
        for (String folder : new String[]{"t1", "t1ce", "t2", "flair"}) {
            Path seriesDir = sub1.resolve(folder);
            Assumptions.assumeTrue(Files.isDirectory(seriesDir), "Missing folder " + folder);
            Path firstDcm;
            try (Stream<Path> s = Files.list(seriesDir)) {
                firstDcm = s.filter(p -> p.toString().endsWith(".dcm")).sorted().findFirst().orElseThrow();
            }
            var meta = extractor.extract(Files.readAllBytes(firstDcm));
            assertEquals("MR", meta.modality(), "Expected MR modality for " + folder);
            assertTrue(meta.studyInstanceUid() != null && !meta.studyInstanceUid().isBlank());
            assertTrue(meta.seriesInstanceUid() != null && !meta.seriesInstanceUid().isBlank());
            assertTrue(meta.sopInstanceUid() != null && !meta.sopInstanceUid().isBlank());
            System.out.printf("MOTUM %s -> seq=%s, desc=%s, TR=%s, TE=%s, thickness=%s%n",
                    folder, meta.sequenceType(), meta.seriesDescription(),
                    meta.repetitionTime(), meta.echoTime(), meta.sliceThickness());
        }
    }
}
