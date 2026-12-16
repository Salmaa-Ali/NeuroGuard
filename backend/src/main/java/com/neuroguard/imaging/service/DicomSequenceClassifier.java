package com.neuroguard.imaging.service;

import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Identifies MRI sequence types (T1, T2, FLAIR, T1+C, DWI, etc.) from DICOM tags.
 * Output labels align with {@code MriProtocolService} sequence normalization.
 */
public final class DicomSequenceClassifier {

    private static final Pattern T1_TOKEN_PATTERN =
            Pattern.compile("(?:^|[^A-Z0-9]|(?:3D|AX|SAG|COR))T1(?![0-9])");
    private static final Pattern T2_TOKEN_PATTERN =
            Pattern.compile("(?:^|[^A-Z0-9]|(?:3D|AX|SAG|COR))T2(?![0-9])");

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
        String descText = normalizeText(seriesDescription);
        String techText = normalizeText(safe(sequenceName) + " " + safe(scanningSequence));
        String contrastText = (descText + " " + techText + " " + normalizeText(scanOptions)).trim();

        boolean hasContrast = (contrastAgent != null && !contrastAgent.isBlank()
                && !contrastAgent.equalsIgnoreCase("NONE"))
                || hasContrastMarker(contrastText);

        String fromDesc = classifyFromText(descText, hasContrast);
        if (fromDesc != null) {
            return fromDesc;
        }

        String fromTech = classifyFromText(techText, hasContrast);
        if (fromTech != null) {
            return fromTech;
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

    private static String classifyFromText(String text, boolean hasContrast) {
        if (text.isEmpty()) {
            return null;
        }
        if (text.contains("FLAIR") || text.contains("DARK FLUID")) {
            return "FLAIR";
        }
        if (text.contains("SWI") || text.contains("T2*") || text.contains("T2STAR")
                || text.contains("SUSCEPT")) {
            return "T2*/SWI";
        }
        if (text.contains("DWI") || text.contains("DIFFUSION") || text.contains("ADC")
                || text.contains("DTI") || text.contains("TRACE")) {
            return "DWI";
        }
        if (text.contains("MRA") || text.contains("ANGIO") || text.contains("TOF")) {
            return "MRA";
        }
        if (T1_TOKEN_PATTERN.matcher(text).find()) {
            if (hasContrast) {
                return "T1+C";
            }
            if (text.contains("3D") || text.contains("MPRAGE") || text.contains("SPGR")
                    || text.contains("BRAVO") || text.contains("FSPGR")) {
                return "T1(3D)";
            }
            return "T1";
        }
        if (T2_TOKEN_PATTERN.matcher(text).find()) {
            return "T2";
        }
        return null;
    }

    private static boolean hasContrastMarker(String text) {
        return text.contains("POST")
                || text.contains("CONTRAST")
                || text.contains("+C")
                || text.contains("C+")
                || text.contains("GAD")
                || text.matches(".*\\bGD\\b.*")
                || text.matches(".*\\bT1C\\b.*")
                || text.matches(".*\\bT1CE\\b.*")
                || text.matches(".*\\bT1WCE\\b.*")
                || text.matches(".*\\bCE\\b.*");
    }

    private static String normalizeText(String value) {
        return safe(value)
                .toUpperCase(Locale.ROOT)
                .replace("_", " ")
                .replace("-", " ")
                .trim();
    }

    private static String safe(String value) {
        return value == null ? "" : value.trim();
    }
}
