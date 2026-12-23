# Biomedical safety

AIOTA Smart Health Lab is an **educational training platform**. It is not certified as a medical device and
makes no claim of clinical accuracy, diagnostic value or suitability for patient monitoring. It gives no
treatment recommendations.

## Rules for human-connected measurements (ECG, EEG, EMG, EOG, GSR, bio-impedance)

1. Start every exercise in simulation.
2. Use acquisition hardware with appropriate, verified electrical isolation between the person and any
   mains-connected equipment, including a laptop on its charger, a monitor or the Raspberry Pi's mains adapter.
3. USB power, a battery alone, or a miniature circuit breaker (MCB) does **not** by itself guarantee the safety of
   a person connected to electrodes.
4. Do not connect electrodes to anyone with a pacemaker or other implanted electronic device, or to broken skin.
5. Have the setup checked by a qualified person before use with students.

## Stimulation

Human–human interface (HHI) and any electrical stimulation are **simulation only**. Never build or connect a
stimulation circuit from mains (for example 220 V) or any improvised source. Software in this project cannot
and must not bypass physical safety controls.

## Fault training

The Fault Simulation Lab only changes simulated data. Never introduce electrical faults into hardware that is
connected to a person.

## Data protection

Recordings are potentially sensitive personal data. They are visible only to their owner and to reviewers in the
same institution, never public. External AI use is off by default and requires each user's consent; recording
data is sent only when the user opts in for that question. Use pseudonymous session names where possible.
