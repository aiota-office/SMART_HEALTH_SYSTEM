# Experiment library

The 14 experiment manuals live in `backend/app/content/experiments.py` and are served to the app, so they work
offline and stay in one place. Each one contains: objective, theory, measurement principle, components, sensor
and controller specifications, wiring and pin mapping, setup, procedure, calibration, analysis, expected output,
observation table, learning outcomes, viva questions, safety, troubleshooting and a link to its firmware.
Compliance items are matched in the app.

| Code | Experiment | Hardware |
|---|---|---|
| ecg | Electrocardiogram | available |
| eeg | Electroencephalogram rhythms | available |
| emg | Electromyography | available |
| hhi | Human–human interface | simulation only (by design) |
| eog | Electrooculography | available |
| pcg | Phonocardiography | simulation only |
| resp | Respiration rate (radar) | available |
| nibp | Non-invasive blood pressure | simulation only |
| bt | Body surface temperature | available |
| spo2 | Pulse oximetry / PPG | available |
| hr | Heart rate by three methods | available |
| bioz | Bio-impedance | simulation only |
| gsr | Galvanic skin response | available |
| dust | Particulate matter | simulation only |

"Available" means the sensor is procured; bench validation is still pending.
