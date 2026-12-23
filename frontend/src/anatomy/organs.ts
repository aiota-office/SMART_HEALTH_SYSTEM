export type Layer = "skin" | "muscular" | "skeletal" | "circulatory" | "respiratory" | "nervous";
export type OrganId = "heart" | "brain" | "eyes" | "lungs" | "muscles" | "skin" | "circulatory" | "respiratory" | "nervous" | "skeletal";

export interface OrganInfo {
  id: OrganId;
  name: string;
  layer: Layer;
  position: [number, number, number];
  description: string;
  facts: string[];
  sensors: { name: string; note: string }[];
  experiments: string[];
}

export const LAYERS: { id: Layer; label: string }[] = [
  { id: "skin", label: "Skin" },
  { id: "muscular", label: "Muscles" },
  { id: "skeletal", label: "Skeleton" },
  { id: "circulatory", label: "Circulatory" },
  { id: "respiratory", label: "Respiratory" },
  { id: "nervous", label: "Nervous" },
];

export const ORGANS: OrganInfo[] = [
  {
    id: "heart", name: "Heart", layer: "circulatory", position: [0.035, 0.37, 0.06],
    description: "A four-chambered muscular pump. Each beat starts with an electrical impulse from the sinoatrial node that spreads through the atria and ventricles.",
    facts: ["The ECG records this electrical activity from the skin surface, about 1 mV in amplitude.", "Valve closures make the S1 and S2 heart sounds recorded by phonocardiography.", "Each beat sends a pressure pulse through the arteries, seen optically as the PPG."],
    sensors: [
      { name: "ECG", note: "DFRobot Gravity ECG or BioAmp EXG Pill" },
      { name: "Heart rate", note: "From ECG R-peaks, MAX30102 or MR60BHA2 radar" },
      { name: "SpO₂", note: "MAX30102 at the fingertip" },
      { name: "PCG", note: "Future microphone sensor (simulation now)" },
      { name: "NIBP", note: "Future cuff module (simulation now)" },
    ],
    experiments: ["ecg", "hr", "spo2", "pcg", "nibp"],
  },
  {
    id: "brain", name: "Brain", layer: "nervous", position: [0, 0.76, 0.0],
    description: "Billions of neurons whose synchronised activity produces small rhythmic potentials at the scalp.",
    facts: ["EEG rhythms are grouped into delta, theta, alpha, beta and gamma bands.", "Scalp EEG is measured in microvolts, about a thousand times smaller than ECG.", "A single EEG channel cannot show which brain region is active."],
    sensors: [{ name: "EEG", note: "BioAmp EXG Pill, single channel" }],
    experiments: ["eeg"],
  },
  {
    id: "eyes", name: "Eyes", layer: "nervous", position: [0, 0.73, 0.1],
    description: "Each eye behaves like an electrical dipole: the cornea is positive relative to the retina.",
    facts: ["Rotating the eye changes the potential measured by electrodes beside it (EOG).", "Blinks produce short, large deflections."],
    sensors: [{ name: "EOG", note: "BioAmp EXG Pill with three electrodes" }],
    experiments: ["eog"],
  },
  {
    id: "lungs", name: "Lungs", layer: "respiratory", position: [0.09, 0.38, 0],
    description: "Paired, spongy organs where oxygen enters the blood and carbon dioxide leaves it.",
    facts: ["Adults at rest typically breathe about 12–20 times per minute.", "Chest wall movement can be sensed without contact by 60 GHz radar."],
    sensors: [{ name: "Respiration", note: "Seeed MR60BHA2 radar (not electrode based)" }],
    experiments: ["resp"],
  },
  {
    id: "respiratory", name: "Respiratory system", layer: "respiratory", position: [0, 0.52, 0.02],
    description: "Airways from the nose and trachea through the bronchi into the lungs.",
    facts: ["Breathing changes thoracic impedance, which electrode-based respiration monitors measure."],
    sensors: [{ name: "Respiration", note: "MR60BHA2 radar; electrode impedance hardware is not procured" }],
    experiments: ["resp", "bioz"],
  },
  {
    id: "muscles", name: "Skeletal muscles", layer: "muscular", position: [0.27, 0.2, 0.03],
    description: "Muscles contract when motor neurons fire, producing electrical activity measurable at the skin (EMG).",
    facts: ["EMG amplitude rises with contraction effort.", "EMG is broadband noise-like, so it is usually analysed by RMS or envelope."],
    sensors: [{ name: "EMG", note: "Grove EMG Detector or BioAmp EXG Pill" }, { name: "HHI", note: "Concept only — simulation" }],
    experiments: ["emg", "hhi"],
  },
  {
    id: "skin", name: "Skin", layer: "skin", position: [-0.24, 0.05, 0.08],
    description: "The body's largest organ. Sweat gland activity changes its electrical conductance; its surface emits infrared radiation.",
    facts: ["GSR tracks sympathetic arousal, not a specific emotion.", "Infrared sensors measure surface temperature, which is below core temperature."],
    sensors: [{ name: "GSR", note: "Grove GSR on two fingers" }, { name: "Surface temperature", note: "MLX90614-DCC infrared" }],
    experiments: ["gsr", "bt"],
  },
  {
    id: "circulatory", name: "Circulatory system", layer: "circulatory", position: [-0.08, 0.1, 0.05],
    description: "Arteries carry blood away from the heart and veins return it.",
    facts: ["Pulse waves travelling through arteries are what the PPG and NIBP methods sense."],
    sensors: [{ name: "PPG / SpO₂", note: "MAX30102" }, { name: "NIBP", note: "Future cuff module (simulation)" }],
    experiments: ["spo2", "nibp"],
  },
  {
    id: "nervous", name: "Nervous system", layer: "nervous", position: [0, 0.15, -0.07],
    description: "The brain, spinal cord and peripheral nerves carry electrical signals throughout the body.",
    facts: ["Motor nerves trigger muscle contractions seen in EMG.", "Autonomic nerves control sweat glands, seen in GSR."],
    sensors: [{ name: "EEG", note: "BioAmp EXG Pill" }, { name: "EMG", note: "Grove EMG" }, { name: "GSR", note: "Grove GSR" }],
    experiments: ["eeg", "emg", "gsr"],
  },
  {
    id: "skeletal", name: "Skeletal system", layer: "skeletal", position: [0.1, -0.45, 0],
    description: "The skeleton supports the body. Bones have high electrical impedance compared with muscle and blood.",
    facts: ["Reference electrodes are often placed over bone, where muscle activity is low."],
    sensors: [{ name: "Bio-impedance", note: "Future module (simulation)" }],
    experiments: ["bioz"],
  },
];

export const WHOLE_BODY = {
  name: "Whole body and environment",
  items: [
    { name: "Bio-impedance (body composition)", experiment: "bioz", note: "Simulation only — no hardware procured" },
    { name: "Dust / particulate matter", experiment: "dust", note: "Environmental, simulation only" },
  ],
};

export const byId = (id: string) => ORGANS.find((o) => o.id === id);
