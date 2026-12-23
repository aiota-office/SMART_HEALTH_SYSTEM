"""Procured hardware inventory and the client specification compliance tracker."""

# (uid, name, sku, type, quantity, interface note)
INVENTORY = [
    ("ecg-001", "DFRobot Gravity Analog Heart Rate (ECG) Sensor", "1356234", "ECG", 1, "Analog output"),
    ("spo2-001", "DFRobot Gravity MAX30102 Heart Rate and Oximeter", "1254410", "SPO2", 1, "I2C/UART via on-board MCU"),
    ("gsr-001", "Seeed Studio Grove GSR Sensor", "765925", "GSR", 1, "Analog output"),
    ("temp-001", "DFRobot Gravity MLX90614-DCC IR Temperature", "1074720", "TEMP", 1, "I2C, address 0x5A"),
    ("exg-001", "BioAmp EXG Pill (assembled) #1", "R110655", "EEG", 1, "Single-channel analog"),
    ("exg-002", "BioAmp EXG Pill (assembled) #2", "R110655", "EOG", 1, "Single-channel analog"),
    ("lcd-001", "Waveshare 10.1in HDMI LCD (B) touchscreen", "938877", "DISPLAY", 1, "HDMI + USB touch"),
    ("pi-001", "Raspberry Pi 4 Model B 4GB", "471149", "GATEWAY", 1, "Local server"),
    ("mega", "ATmega2560-16U2 Arduino Mega board", "14135", "MCU", 14, "5 V logic"),
    ("esp32", "ESP32-WROOM-32 38-pin board", "1165429", "MCU", 12, "3.3 V logic"),
    ("radar-001", "Seeed MR60BHA2 60 GHz breathing and heartbeat radar", "R195939", "RADAR", 1, "UART (kit with XIAO ESP32C6)"),
    ("emg-001", "Seeed Studio Grove EMG Detector", "1135209", "EMG", 1, "Analog output"),
]

# (requirement, status, what the planned hardware provides, limitation or action)
# status: meets | partial | does_not_meet | pending | clarification | upgrade
COMPLIANCE = [
    ("ATmega2560 MCU", "meets", "Arduino Mega boards use the ATmega2560.", "Confirm chip marking on delivered boards."),
    ("256 KB Flash", "meets", "ATmega2560 has 256 KB flash.", "Part is used by the bootloader."),
    ("Arduino bootloader", "pending", "Mega boards normally ship with the bootloader.", "Verify by uploading to each board."),
    ("Four-channel external ADC", "upgrade", "No external ADC is in the procurement list; the Mega's internal ADC is 10-bit.",
     "Add an external ADC module (for example a 4-channel 24-bit converter)."),
    ("Bluetooth UART at 9600 bps", "upgrade", "Mega has spare UARTs; no Bluetooth module is listed.",
     "Add an HC-05 class module. 9600 bps carries scalar or reduced-rate data only, never full-rate 24-bit 8 kSPS raw waveforms."),
    ("ECG signal generator, 80 BPM and 1 mV", "partial", "A software virtual generator provides 80 BPM and 1 mV (labelled simulation).",
     "No electrical generator output exists. A hardware generator or DAC plus attenuator is needed if a physical 1 mV signal is required."),
    ("EOG three-electrode measurement", "pending", "BioAmp EXG Pill supports IN+, IN- and REF electrodes.",
     "Needs isolated acquisition and bench verification."),
    ("EOG filters 0.5 Hz HP and 4.5 Hz LP", "partial", "Implementable as digital filters in software.",
     "The board's analog front-end cutoffs differ; if analog filters are required, add them in hardware."),
    ("EMG three-electrode measurement", "pending", "Grove EMG / BioAmp EXG use three electrodes.", "Bench verification pending."),
    ("ECG 24-bit ADC, maximum 8 kSPS", "does_not_meet", "DFRobot analog ECG has no 24-bit ADC; data is read by the 10-bit Mega ADC.",
     "Requires a 24-bit ECG front end (for example ADS1292R/ADS1298 class)."),
    ("SpO2 22-bit ADC", "does_not_meet", "MAX30102 has an 18-bit ADC.",
     "Choose a 22-bit optical front end (for example AFE4490 class) or accept 18-bit in writing."),
    ("Respiration by electrodes with 24-bit acquisition", "does_not_meet", "MR60BHA2 is radar based, not electrode based.",
     "Requires impedance-respiration hardware (for example ADS1292R)."),
    ("NIBP cuff-based measurement", "upgrade", "No cuff, pump, valve or pressure sensor is listed.", "Simulation only."),
    ("Bio-impedance measurement", "upgrade", "No bio-impedance front end is listed.", "Simulation only."),
    ("EEG filtering requirements", "clarification", "Digital filters are configurable.", "The client must state the required cutoffs and order."),
    ("10 inch HDMI IPS touchscreen 1280 x 800", "pending", "Waveshare 10.1in HDMI LCD (B) is listed at 1280 x 800.",
     "Confirm panel type and resolution on the delivered unit."),
    ("Raspberry Pi 4 gateway", "pending", "Raspberry Pi 4 4GB is listed; ARM64 deployment files are provided.",
     "Not yet tested on the physical board."),
    ("SWD debugging (noted limitation)", "does_not_meet", "ATmega2560 does not support SWD.", "Use ISP or JTAG."),
    ("BioAmp EXG Pill channel count (noted limitation)", "partial", "Each BioAmp EXG Pill is a single-channel analog front end.",
     "Two units give at most two simultaneous channels."),
]
