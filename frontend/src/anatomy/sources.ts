/*
 * Measurement sources and where they act on the body. Coordinates match ProceduralBody
 * (metres, y up, the body faces +z, the person's left side is +x).
 */
import type { OrganId } from "./organs";

export type V3 = [number, number, number];
export type MarkerKind = "electrode" | "reference" | "clip" | "cuff" | "radar" | "ir" | "mic" | "particles";

export interface Placement {
  label: string;
  kind: MarkerKind;
  position: V3;
  /** Outward surface direction (electrodes face along it). */
  normal?: V3;
  /** For the cuff: the limb axis it wraps around. */
  axis?: V3;
}

export interface SourceInfo {
  id: string;
  name: string;
  full: string;
  color: string;
  measures: string;
  origin: string;
  /** Mesh regions to highlight (see ProceduralBody). */
  regions: string[];
  /** Organs used for selection and for highlighting an imported GLB. */
  organs: OrganId[];
  bodyParts: string[];
  placements: Placement[];
  /** Front-end device the leads run to, drawn beside the body. */
  device?: { position: V3; label: string };
  steps: string[];
  hardware: string;
  status: "procured" | "simulation";
  signal: string;
  experiment: string;
  channel: string;
  window: number;
  camera: { target: V3; offset: V3 };
  note?: string;
  /** Live experiment page opened by this source's body hotspot. */
  page?: string;
  /** Where the hotspot dot sits on the body (defaults to the first placement). */
  dot?: V3;
  /** Live hardware lab for this source (button in the info panel). */
  lab?: string;
}

const FRONT: V3 = [0, 0, 1];

export const SOURCES: SourceInfo[] = [
  {
    id: "ECG", name: "ECG", full: "Electrocardiogram", color: "#22d3ee",
    measures: "The electrical activity of the heart, seen at the skin surface.",
    origin: "Each heartbeat starts in the sinoatrial node; the depolarisation wave spreading through the atria (P wave) and ventricles (QRS) and their recovery (T wave) create a changing potential across the chest.",
    regions: ["heart"], organs: ["heart"], bodyParts: ["Heart (cardiac conduction system)", "Chest skin (electrode sites)"],
    placements: [
      { label: "RA (right arm / below right clavicle)", kind: "electrode", position: [-0.115, 0.49, 0.082], normal: [-0.25, 0.1, 1] },
      { label: "LA (left arm / below left clavicle)", kind: "electrode", position: [0.115, 0.49, 0.082], normal: [0.25, 0.1, 1] },
      { label: "RL reference (lower right abdomen)", kind: "reference", position: [-0.1, 0.15, 0.058], normal: [-0.2, 0, 1] },
    ],
    device: { position: [0.36, 0.22, 0.22], label: "ECG front end (AD8232 class) → Mega A0" },
    steps: ["Clean the skin and use fresh gel electrodes.", "Place RA below the right clavicle, LA below the left clavicle and the reference on the lower right abdomen.", "Keep leads short and still; sit relaxed."],
    hardware: "DFRobot Gravity analog ECG or BioAmp EXG Pill (procured)", status: "procured",
    signal: "About 1 mV peak (R wave); useful band 0.5–40 Hz; simulated at 250 samples/s.",
    experiment: "ecg", channel: "ECG", window: 5, lab: "/lab/biosignals",
    camera: { target: [0, 0.38, 0], offset: [0.5, 0.15, 1.6] },
  },
  {
    id: "EEG", name: "EEG", full: "Electroencephalogram", color: "#a78bfa",
    measures: "Summed electrical activity of cortical neurons, measured on the scalp.",
    origin: "Synchronised post-synaptic potentials of millions of cortical neurons produce microvolt rhythms (delta, theta, alpha, beta, gamma).",
    regions: ["brain"], organs: ["brain"], bodyParts: ["Brain (cerebral cortex, frontal lobe under the electrodes)"],
    placements: [
      { label: "Fp1 (left forehead)", kind: "electrode", position: [0.028, 0.815, 0.091], normal: [0.3, 0.3, 1] },
      { label: "Fp2 (right forehead)", kind: "electrode", position: [-0.028, 0.815, 0.091], normal: [-0.3, 0.3, 1] },
      { label: "Reference (behind the ear, mastoid)", kind: "reference", position: [0.079, 0.722, -0.03], normal: [1, 0, -0.3] },
    ],
    device: { position: [-0.12, 0.6, 0.15], label: "BioAmp EXG Pill → Mega A0" },
    steps: ["Clean forehead skin; use a headband to hold the electrodes.", "Place two electrodes on the forehead and the reference behind the ear.", "Sit still with relaxed jaw; compare eyes open and eyes closed."],
    hardware: "BioAmp EXG Pill, single channel (procured)", status: "procured",
    signal: "10–100 µV; bands 0.5–45 Hz; simulated at 250 samples/s.",
    experiment: "eeg", channel: "EEG", window: 4, lab: "/lab/biosignals",
    camera: { target: [0, 0.76, 0], offset: [0.45, 0.12, 0.7] },
    note: "One channel cannot show which brain region is active; the whole brain is highlighted only to show the organ.",
  },
  {
    id: "EMG", name: "EMG", full: "Electromyogram", color: "#34d399",
    measures: "Electrical activity of a skeletal muscle when it contracts.",
    origin: "Motor neurons fire motor units; their action potentials sum into a broadband signal whose amplitude grows with effort.",
    regions: ["forearm_l"], organs: ["muscles"], bodyParts: ["Left forearm flexor muscles", "Elbow bone (reference)"],
    placements: [
      { label: "Electrode 1 (forearm muscle belly)", kind: "electrode", position: [0.265, 0.2, 0.041], normal: [0.2, 0, 1] },
      { label: "Electrode 2 (along the fibres)", kind: "electrode", position: [0.276, 0.13, 0.048], normal: [0.2, 0, 1] },
      { label: "Reference (elbow, over bone)", kind: "reference", position: [0.25, 0.28, -0.046], normal: [0.3, 0, -1] },
    ],
    device: { position: [0.12, 0.05, 0.22], label: "Grove EMG / BioAmp EXG → Mega A0" },
    steps: ["Place two electrodes 2–3 cm apart along the forearm muscle.", "Put the reference on the bony elbow.", "Alternate 2 s gripping and 2 s rest."],
    hardware: "Seeed Grove EMG Detector or BioAmp EXG Pill (procured)", status: "procured",
    signal: "Up to a few mV, broadband 20–450 Hz; simulated at 500 samples/s.",
    experiment: "emg", channel: "EMG", window: 6, lab: "/lab/biosignals",
    camera: { target: [0.27, 0.18, 0], offset: [0.55, 0.1, 0.7] },
  },
  {
    id: "EOG", name: "EOG", full: "Electrooculogram", color: "#fbbf24",
    measures: "Eye movements and blinks from the corneo-retinal potential.",
    origin: "The cornea is positive relative to the retina, so the eye acts like a dipole; rotating it changes the voltage between electrodes beside the eyes.",
    regions: ["eyes"], organs: ["eyes"], bodyParts: ["Eyes (cornea–retina dipole)", "Skin beside the eyes"],
    placements: [
      { label: "Left outer canthus", kind: "electrode", position: [0.068, 0.757, 0.065], normal: [1, 0, 0.6] },
      { label: "Right outer canthus", kind: "electrode", position: [-0.068, 0.757, 0.065], normal: [-1, 0, 0.6] },
      { label: "Reference (forehead centre)", kind: "reference", position: [0, 0.83, 0.09], normal: [0, 0.4, 1] },
    ],
    device: { position: [0.17, 0.58, 0.05], label: "BioAmp EXG Pill → Mega A0" },
    steps: ["Place electrodes at the outer corners of both eyes (horizontal EOG).", "Reference on the forehead.", "Look left and right at targets; blink on cue."],
    hardware: "BioAmp EXG Pill (procured)", status: "procured",
    signal: "50–3500 µV; 0.5–4.5 Hz band per the client requirement; simulated at 100 samples/s.",
    experiment: "eog", channel: "EOG", window: 8, lab: "/lab/biosignals",
    camera: { target: [0, 0.76, 0], offset: [0.25, 0.05, 0.6] },
  },
  {
    id: "PPG", name: "PPG", full: "Photoplethysmogram (pulse wave, SpO₂)", color: "#f472b6",
    measures: "Blood volume pulses in the fingertip, used for heart rate and SpO₂.",
    origin: "Each heartbeat pushes a pressure wave through the arteries; the extra blood in the fingertip absorbs more red and infrared light.",
    regions: ["hand_l", "arm_artery_l", "heart"], organs: ["circulatory", "heart"], bodyParts: ["Left index fingertip (capillary bed)", "Arteries of the arm", "Heart (pulse source)"],
    placements: [{ label: "MAX30102 optical sensor on the fingertip", kind: "clip", position: [0.324, -0.135, 0.049] }],
    steps: ["Rest the fingertip lightly on the sensor window; do not press hard.", "Block ambient light and keep still.", "Wait several seconds for SpO₂ and heart rate to settle."],
    hardware: "DFRobot Gravity MAX30102 (procured; reports SpO₂ and heart rate)", status: "procured",
    signal: "Relative optical units; pulse 0.5–4 Hz; simulated at 100 samples/s.",
    experiment: "spo2", channel: "PPG", window: 5,
    camera: { target: [0.3, -0.08, 0], offset: [0.5, 0.15, 0.7] },
  },
  {
    id: "RESP", name: "RESP", full: "Respiration", color: "#2dd4bf",
    measures: "Breathing rate from chest wall movement.",
    origin: "Breathing expands and contracts the lungs and moves the chest wall by a few millimetres, which 60 GHz radar detects without contact.",
    regions: ["lungs", "airways"], organs: ["lungs", "respiratory"], bodyParts: ["Lungs", "Airways (trachea, bronchi)", "Chest wall"],
    placements: [{ label: "MR60BHA2 radar, 0.4–1.5 m in front of the chest", kind: "radar", position: [0, 0.4, 0.55], normal: [0, 0, -1] }],
    steps: ["Mount the radar facing the chest at 0.4–1.5 m.", "Sit still; other movement swamps chest motion.", "Compare with a one-minute manual breath count."],
    hardware: "Seeed MR60BHA2 60 GHz radar (procured; not electrode based)", status: "procured",
    signal: "Breathing 0.1–1 Hz (6–60 breaths/min); simulated at 25 samples/s.",
    experiment: "resp", channel: "RESP", window: 15,
    camera: { target: [0, 0.38, 0.15], offset: [1.2, 0.25, 1.1] },
  },
  {
    id: "PCG", name: "PCG", full: "Phonocardiogram (heart sounds)", color: "#fb7185",
    measures: "Heart sounds S1 and S2 recorded from the chest.",
    origin: "Closure of the mitral and tricuspid valves (S1) and the aortic and pulmonary valves (S2) vibrates the chest wall.",
    regions: ["heart"], organs: ["heart"], bodyParts: ["Heart valves", "Chest wall at the cardiac apex"],
    placements: [{ label: "Contact microphone at the cardiac apex", kind: "mic", position: [0.06, 0.37, 0.094], normal: [0.15, 0, 1] }],
    device: { position: [0.3, 0.25, 0.05], label: "Microphone amplifier (future hardware)" },
    steps: ["Place the chest piece on the left side of the chest near the apex.", "Hold still in a quiet room.", "Identify S1 and S2 in each cycle."],
    hardware: "Future microphone-based PCG sensor — simulation only", status: "simulation",
    signal: "Sound vibration 20–200 Hz; simulated at 1000 samples/s.",
    experiment: "pcg", channel: "PCG", window: 3,
    camera: { target: [0.03, 0.38, 0], offset: [0.35, 0.1, 1.2] },
  },
  {
    id: "GSR", name: "GSR", full: "Galvanic skin response", color: "#4ade80",
    measures: "Skin conductance, which changes with sweat gland activity.",
    origin: "Sympathetic nerves activate eccrine sweat glands, most dense on the palms and fingers, raising skin conductance.",
    regions: ["hand_r"], organs: ["skin"], bodyParts: ["Right index and middle fingers (palmar skin, sweat glands)"],
    placements: [
      { label: "Finger electrode (index)", kind: "electrode", position: [-0.322, -0.12, 0.052], normal: [0, 0, 1] },
      { label: "Finger electrode (middle)", kind: "electrode", position: [-0.311, -0.125, 0.054], normal: [0, 0, 1] },
    ],
    device: { position: [-0.18, -0.2, 0.15], label: "Grove GSR → Mega A1" },
    steps: ["Strap the two electrodes on the index and middle fingers.", "Wait two minutes for a stable baseline.", "Note the response to a stimulus (a sound, a question)."],
    hardware: "Seeed Grove GSR (procured)", status: "procured",
    signal: "About 1–20 µS; slow changes below 1 Hz; simulated at 10 samples/s.",
    experiment: "gsr", channel: "GSR", window: 30, lab: "/lab/biosignals",
    camera: { target: [-0.3, -0.1, 0], offset: [-0.5, 0.15, 0.7] },
  },
  {
    id: "NIBP", name: "NIBP", full: "Non-invasive blood pressure", color: "#f97316",
    measures: "Systolic and diastolic blood pressure by the oscillometric method.",
    origin: "As an upper-arm cuff deflates, the brachial artery starts to pulse; the oscillations are largest near mean arterial pressure.",
    regions: ["upperarm_l", "arm_artery_l"], organs: ["circulatory"], bodyParts: ["Left upper arm", "Brachial artery"],
    placements: [{ label: "Cuff around the upper arm (brachial artery)", kind: "cuff", position: [0.217, 0.42, -0.004], axis: [0.06, -0.27, 0.01] }],
    device: { position: [0.32, 0.2, -0.12], label: "Pump, valve and pressure sensor (future hardware)" },
    steps: ["Wrap the cuff 2–3 cm above the elbow at heart level.", "Sit still with the arm supported.", "Let the cuff inflate and slowly deflate."],
    hardware: "Future cuff-based NIBP module — simulation only", status: "simulation",
    signal: "Cuff pressure 0–200 mmHg with small pulse oscillations; simulated at 50 samples/s (40 s cycle).",
    experiment: "nibp", channel: "NIBP", window: 40,
    camera: { target: [0.22, 0.38, 0], offset: [0.75, 0.15, 0.6] },
  },
  {
    id: "BIOZ", name: "BIOZ", full: "Bio-impedance", color: "#60a5fa",
    measures: "Electrical impedance of body tissue (water, fat, breathing).",
    origin: "A tiny safe alternating current passes from hand to foot; water-rich tissue and blood conduct well, fat and bone poorly.",
    regions: ["muscles", "circulatory"], organs: ["muscles", "circulatory", "skin"], bodyParts: ["Whole-body tissue path from right hand to right foot", "Muscle and blood (conductive water)"],
    placements: [
      { label: "Wrist electrodes (current + sense)", kind: "electrode", position: [-0.292, 0.03, 0.058], normal: [-0.3, 0, 1] },
      { label: "Ankle electrodes (current + sense)", kind: "electrode", position: [-0.1, -0.86, 0.024], normal: [0, 0, 1] },
    ],
    device: { position: [-0.55, -0.4, 0.2], label: "Bio-impedance analyser (future hardware)" },
    steps: ["Lie down for a few minutes so body fluids settle.", "Place current and sense electrodes on the right wrist and ankle.", "Measure at a fixed frequency (often 50 kHz)."],
    hardware: "Future bio-impedance module — simulation only", status: "simulation",
    signal: "About 400–600 Ω baseline with small breathing changes; simulated at 50 samples/s.",
    experiment: "bioz", channel: "BIOZ", window: 10,
    camera: { target: [-0.05, -0.1, 0], offset: [-0.6, 0.2, 3.2] },
  },
  {
    id: "TEMP", name: "TEMP", full: "Body surface temperature", color: "#facc15",
    measures: "Skin surface temperature from its infrared emission (non-contact).",
    origin: "Every surface emits infrared radiation that rises with temperature; a thermopile sensor converts it to a reading.",
    regions: ["head"], organs: ["skin"], bodyParts: ["Forehead skin (temporal area) — body surface, not core temperature"],
    placements: [{ label: "MLX90614 infrared sensor, 1–3 cm from the forehead", kind: "ir", position: [0, 0.81, 0.17], normal: [0, 0, -1] }],
    steps: ["Hold the sensor 1–3 cm from dry skin so the target fills its field of view.", "Wait for the reading to stabilise.", "Remember this is surface, not core, temperature."],
    hardware: "DFRobot Gravity MLX90614-DCC (procured)", status: "procured",
    signal: "Skin surface typically 30–36 °C; simulated at 2 samples/s.",
    experiment: "bt", channel: "TEMP", window: 30, page: "/lab/temperature", dot: [0.035, 0.83, 0.09],
    camera: { target: [0, 0.78, 0.05], offset: [0.4, 0.1, 0.65] },
  },
  {
    id: "DUST", name: "DUST", full: "Dust / particulate matter", color: "#94a3b8",
    measures: "Concentration of airborne particles (PM2.5, PM10) in the room.",
    origin: "Fine particles are inhaled through the airways and can reach deep into the lungs; an optical sensor counts the light they scatter.",
    regions: ["airways", "lungs"], organs: ["respiratory", "lungs"], bodyParts: ["Airways and lungs (where inhaled particles go)"],
    placements: [{ label: "Room air with particles (sensor is not worn)", kind: "particles", position: [0, 0.74, 0.3] }],
    steps: ["Place the sensor at breathing height in the room, away from direct airflow.", "Let it warm up.", "Log the concentration over time."],
    hardware: "Future dust sensor — simulation only", status: "simulation",
    signal: "Typically 0–500 µg/m³; simulated at 1 sample/s.",
    experiment: "dust", channel: "DUST", window: 30, dot: [-0.22, 0.74, 0.25],
    camera: { target: [0, 0.55, 0.1], offset: [0.9, 0.15, 1.3] },
    note: "Environmental measurement — the body parts show where inhaled particles act, not where a sensor is attached.",
  },
];

export const sourceById = (id: string | null | undefined) => SOURCES.find((s) => s.id === id);
export { FRONT };
