/**
 * How each measurement is acquired with the lab's sensor kit. Shown wherever a value is not being
 * received, instead of a generated stand-in: no reading is ever invented to fill a gap.
 */
export interface Acquire {
  /** Kit board(s) that provide it, or null when the kit has no sensor for it yet. */
  board: string | null;
  /** One short instruction. */
  how: string;
  lab: string;
}

const CONNECT = "Upload its program in Firmware Upload, then connect the board in the Biosignal Lab by USB, Bluetooth or Wi-Fi.";

export const ACQUIRE: Record<string, Acquire> = {
  heart_rate: { board: "SH-ECG-001 (ECG electrodes) or SH-OXI-001 (SEN0518 fingertip)", how: `${CONNECT} Attach the chest electrodes or rest a fingertip on the sensor.`, lab: "/lab/biosignals" },
  spo2: { board: "SH-OXI-001 — DFRobot SEN0518 fingertip module", how: `${CONNECT} Rest a fingertip still on the sensor for about 10 s.`, lab: "/lab/biosignals" },
  respiration_rate: { board: "SH-RESP-001 — MR60BHA2 60 GHz radar", how: `${CONNECT} Sit 0.4–1.5 m in front of the radar and stay still.`, lab: "/lab/biosignals" },
  temperature: { board: "SH-TEMP-001 — MLX90614 infrared thermometer", how: "Connect the board in the Temperature Lab and hold the sensor 1–3 cm from the forehead.", lab: "/lab/temperature" },
  gsr: { board: "SH-GSR-001 — Grove GSR", how: `${CONNECT} Put the two finger electrodes on the index and middle fingers.`, lab: "/lab/biosignals" },
  ECG: { board: "SH-ECG-001 (DFRobot SEN0213) or a BioAmp EXG board in ECG mode", how: `${CONNECT} Place RA, LA and RL electrodes as shown in the ECG experiment.`, lab: "/lab/biosignals" },
  EEG: { board: "SH-EXG-001 / SH-EXG-002 — BioAmp EXG Pill in EEG mode", how: `${CONNECT} Place forehead electrodes with a reference behind the ear.`, lab: "/lab/biosignals" },
  EOG: { board: "SH-EXG-001 / SH-EXG-002 — BioAmp EXG Pill in EOG mode", how: `${CONNECT} Place electrodes beside each eye with a forehead reference.`, lab: "/lab/biosignals" },
  EMG: { board: "SH-EMG-001 (Grove EMG v4.1) or a BioAmp EXG board in EMG mode", how: `${CONNECT} Place two electrodes along the forearm muscle and a reference on the elbow.`, lab: "/lab/biosignals" },
  EMG_RMS: { board: "SH-EMG-001 — Grove EMG v4.1", how: `${CONNECT} Place two electrodes along the forearm muscle and a reference on the elbow.`, lab: "/lab/biosignals" },
  GSR: { board: "SH-GSR-001 — Grove GSR", how: `${CONNECT} Put the two finger electrodes on the index and middle fingers.`, lab: "/lab/biosignals" },
  TEMP: { board: "SH-TEMP-001 — MLX90614 infrared thermometer", how: "Connect the board in the Temperature Lab and hold the sensor 1–3 cm from the forehead.", lab: "/lab/temperature" },
  PPG: { board: null, how: "The kit's SEN0518 reports heart rate and SpO₂ but not the raw pulse waveform. A raw PPG needs a MAX30102-type sensor.", lab: "/lab/biosignals" },
  RESP: { board: null, how: "The kit's MR60BHA2 radar reports breathing rate, not a breathing waveform. The rate appears as a value.", lab: "/lab/biosignals" },
  PCG: { board: null, how: "Heart sounds need a contact microphone module, which is not in the current kit.", lab: "/experiments" },
  NIBP: { board: null, how: "Blood pressure needs a cuff, pump and pressure sensor module, which is not in the current kit.", lab: "/experiments" },
  BIOZ: { board: null, how: "Bio-impedance needs an impedance analyser module, which is not in the current kit.", lab: "/experiments" },
  DUST: { board: null, how: "Dust needs a particulate sensor, which is not in the current kit.", lab: "/experiments" },
};

export const acquireFor = (key: string): Acquire | undefined => ACQUIRE[key];
