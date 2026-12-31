import i18n from "i18next";
import { initReactI18next } from "react-i18next";

// English is complete. Hindi and Kannada are registered so content can be added without code
// changes; untranslated keys fall back to English.
const en = {
  nav: {
    // Groups
    lab: "Hardware Lab", analyze: "Analysis", learn: "Learning", manage: "Management",
    // Short labels: the page header carries the full title.
    home: "Home", dashboard: "Dashboard", live: "Live Monitor", twin: "Digital Twin",
    oscilloscope: "Oscilloscope", analytics: "Signal Analytics", recordings: "Recordings", reports: "Reports",
    experiments: "Experiments", anatomy: "3D Anatomy", simulation: "Simulation Lab", faults: "Fault Lab",
    assistant: "AI Assistant", learning: "Learning Portal", quizzes: "Quizzes", achievements: "Achievements",
    devices: "IoT Devices", calibration: "Calibration", temperature: "Temperature Lab", biosignals: "Biosignal Lab",
    firmware: "Firmware Upload", compliance: "Compliance", faculty: "Faculty", admin: "Administration", docs: "Help & Docs",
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
