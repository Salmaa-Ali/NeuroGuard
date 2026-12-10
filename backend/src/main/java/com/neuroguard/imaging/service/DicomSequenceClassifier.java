package com.neuroguard.imaging.service;

import java.util.Locale;

/**
 * Identifies MRI sequence types (T1, T2, FLAIR, T1+C, DWI, etc.) from DICOM tags.
 * Output labels align with {@code MriProtocolService} sequence normalization.
 */
public final class DicomSequenceClassifier {

    private DicomSequenceClassifier() {
    }

    public static String classify(
            String seriesDescription,
            String sequenceName,
            String scanningSequence,
            String scanOptions,
            String contrastAgent,
            Double repetitionTime,
            Double echoTime
    ) {
        String combined = (safe(seriesDescription) + " " + safe(sequenceName) + " "
                + safe(scanningSequence) + " " + safe(scanOptions))
                .toUpperCase(Locale.ROOT)
                .replace("_", " ")
                .replace("-", " ");

        boolean hasContrast = (contrastAgent != null && !contrastAgent.isBlank()
                && !contrastAgent.equalsIgnoreCase("NONE"))
                || combined.contains("POST")
                || combined.contains("CONTRAST")
                || combined.contains("+C")
                || combined.contains("GAD")
                || combined.matches(".*\\bT1C\\b.*")
                || combined.matches(".*\\bT1CE\\b.*")
                || combined.matches(".*\\bCE\\b.*");

        if (combined.contains("FLAIR") || combined.contains("DARK FLUID")) {
            return "FLAIR";
        }
        if (combined.contains("SWI") || combined.contains("T2*") || combined.contains("T2STAR")
                || combined.contains("SUSCEPT")) {
            return "T2*/SWI";
        }
        if (combined.contains("DWI") || combined.contains("DIFFUSION") || combined.contains("ADC")
                || combined.contains("DTI") || combined.contains("TRACE")) {
            return "DWI";
        }
        if (combined.contains("MRA") || combined.contains("ANGIO") || combined.contains("TOF")) {
            return "MRA";
        }
        if (combined.contains("T1")) {
            if (hasContrast) {
                return "T1+C";
            }
            if (combined.contains("3D") || combined.contains("MPRAGE") || combined.contains("SPGR")
                    || combined.contains("BRAVO") || combined.contains("FSPGR")) {
                return "T1(3D)";
            }
            return "T1";
        }
        if (combined.contains("T2")) {
            return "T2";
        }

        // Heuristic fallback using TR/TE (in ms) when description tags are uninformative
        if (repetitionTime != null && echoTime != null) {
            if (repetitionTime >= 6000 && echoTime >= 80) {
                return "FLAIR";
            }
            if (repetitionTime >= 2000 && echoTime >= 60) {
                return "T2";
            }
            if (repetitionTime <= 900 && echoTime <= 30) {
                return hasContrast ? "T1+C" : "T1";
            }
        }

        return "OTHER";
    }

    private static String safe(String value) {
        return value == null ? "" : value.trim();
    }
}
