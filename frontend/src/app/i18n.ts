import i18n from "i18next";
import { initReactI18next } from "react-i18next";

// English is complete. Hindi and Kannada are registered so content can be added without code
// changes; untranslated keys fall back to English.
const en = {
  nav: {
    monitor: "Monitor", learn: "Learn", lab: "Laboratory", manage: "Manage", help: "Help",
    dashboard: "Dashboard", live: "Live Health Monitor", oscilloscope: "Digital Oscilloscope", analytics: "Signal Analytics",
    experiments: "Biomedical Experiments", anatomy: "3D Human Anatomy", simulation: "Virtual Simulation Lab",
    faults: "Fault Simulation Lab", assistant: "AI Lab Assistant", learning: "Student Learning Portal",
    quizzes: "Assessments and Quizzes", achievements: "Achievements", devices: "IoT Devices", twin: "Hardware Digital Twin",
    calibration: "Calibration Center", temperature: "Temperature Lab (MLX90614)", biosignals: "Biosignal Lab (ESP32)", firmware: "Firmware Upload", recordings: "Recording and Playback", reports: "Experiment Reports",
    compliance: "Specification Compliance", faculty: "Faculty Dashboard", admin: "Administration", docs: "Documentation",
    settings: "Settings",
  },
  disclaimer: "Educational and experimental use only — not a medical device, not for diagnosis or patient monitoring.",
};

i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, hi: { translation: {} }, kn: { translation: {} } },
  lng: "en",
  fallbackLng: "en",
  interpolation: { escapeValue: false },
});

export const LANGUAGES = [
  { code: "en", label: "English" },
  { code: "hi", label: "हिन्दी (translation pending)" },
  { code: "kn", label: "ಕನ್ನಡ (translation pending)" },
];

export default i18n;
