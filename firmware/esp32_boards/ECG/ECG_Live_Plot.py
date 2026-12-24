"""Live DFRobot SEN0213 raw ECG JSON plot. Bench use only.
Usage: python ECG_Live_Plot.py COM22
No firmware change. Close the plot to send STOP.
"""
import argparse
import collections
import json
import math
import queue
import threading
import time

def frame_points(packet):
    """Convert one firmware packet into approximate sample timestamps."""
    if packet.get('type') != 'measurement':
        return []
    samples = packet.get('measurements', {}).get('ecg_adc', [])
    if not samples:
        return []
    try:
        hz = float(packet.get('sampling_hz_observed') or packet.get('sampling_hz_nominal') or 250)
        end = float(packet['uptime_ms']) / 1000
        if not math.isfinite(hz) or not 1 <= hz <= 2000:
            hz = 250.0
        return [(end - (len(samples)-1-i)/hz, float(v)) for i, v in enumerate(samples)]
    except (ValueError, TypeError, KeyError):
        return []

def main():
    p = argparse.ArgumentParser(description='Plot raw ECG ADC JSON over Bluetooth SPP or USB.')
    p.add_argument('port', help='Outgoing Bluetooth COM port, e.g. COM22')
    p.add_argument('--baud', type=int, default=115200)
    p.add_argument('--seconds', type=float, default=10, help='Plot window in seconds')
    args = p.parse_args()
    if not 1 <= args.seconds <= 120:
        p.error('--seconds must be between 1 and 120')
    import serial
    import matplotlib.pyplot as plt
    from matplotlib.animation import FuncAnimation

    try:
        ser = serial.Serial(args.port, args.baud, timeout=0.25, write_timeout=2)
    except serial.SerialException as exc:
        raise SystemExit(f'Cannot open {args.port}: {exc}\nClose other terminals and verify the outgoing COM port.')
    incoming = queue.Queue(maxsize=256)
    running = threading.Event()
    running.set()

    def reader():
        while running.is_set():
            try:
                line = ser.readline()
                if not line:
                    continue
                try:
                    packet = json.loads(line.decode('utf-8', errors='replace'))
                    if not isinstance(packet, dict):
                        continue
                    try:
                        incoming.put_nowait(packet)
                    except queue.Full:
                        incoming.get_nowait()
                        incoming.put_nowait(packet)
                except (json.JSONDecodeError, queue.Empty):
                    continue
            except (serial.SerialException, OSError):
                running.clear()
                break

    worker = threading.Thread(target=reader, daemon=True)
    fig, ax = plt.subplots(figsize=(11, 5))
    trace, = ax.plot([], [], color='#138b75', lw=1.2)
    ax.set_title('SH-ECG-001 | DFRobot SEN0213 raw ADC')
    ax.set_xlabel('Approximate elapsed time (s)')
    ax.set_ylabel('ADC counts (12-bit)')
    ax.grid(alpha=.25)
    ax.set_ylim(-80, 4175)
    ax.set_xlim(0, args.seconds)
    status = ax.text(.01, .98, 'Waiting for JSON...', transform=ax.transAxes,
                     va='top', fontsize=9, bbox=dict(facecolor='white', alpha=.8, edgecolor='none'))
    ts, ys = collections.deque(), collections.deque()
    origin = None
    last = None
    last_seq = None
    latest = None

    def update(_):
        nonlocal origin, last, last_seq, latest
        while True:
            try:
                packet = incoming.get_nowait()
            except queue.Empty:
                break
            if packet.get('device_id') != 'SH-ECG-001':
                continue
            pts = frame_points(packet)
            if not pts:
                if packet.get('type') in ('ack', 'status', 'error'):
                    print(json.dumps(packet))
                continue
            seq = packet.get('sequence')
            if last is not None and pts[-1][0] < last:
                ts.clear(); ys.clear(); origin = None; last = None; last_seq = None
            if origin is None:
                origin = pts[0][0]
            gap = last is not None and (pts[0][0]-last > .012 or
                (isinstance(seq, int) and isinstance(last_seq, int) and seq != last_seq+1))
            if gap:
                ts.append((last-origin + pts[0][0]-origin)/2)
                ys.append(float('nan'))
            for t, v in pts:
                if last is None or t > last:
                    ts.append(t-origin); ys.append(v)
            last = pts[-1][0]; last_seq = seq; latest = packet

        if ts:
            end = ts[-1]
            while len(ts)>1 and ts[0] < end-args.seconds:
                ts.popleft(); ys.popleft()
            trace.set_data(list(ts), list(ys))
            ax.set_xlim(max(0,end-args.seconds), max(args.seconds,end))
        if latest:
            m=latest.get('measurements',{})
            status.set_text(
                f"Bluetooth: {latest.get('bluetooth_connected', '?')} | "
                f"Status: {latest.get('status', '?')} | "
                f"ADC min/max: {m.get('adc_min','?')}/{m.get('adc_max','?')} | "
                f"Missed: {latest.get('missed_samples_total','?')}\n"
                "Raw bench data only. Gaps approximate; no clinical interpretation.")
        if not running.is_set():
            status.set_text('Serial connection closed.')
        return trace, status

    try:
        worker.start()
        time.sleep(0.4)
        ser.write(b'STOP\n')
        time.sleep(0.15)
        ser.write(b'START\n')
        print(f'Connected to {args.port}. START sent. Close the chart to STOP.')
        animation = FuncAnimation(fig, update, interval=100, cache_frame_data=False)
        plt.tight_layout()
        plt.show()
    except KeyboardInterrupt:
        pass
    finally:
        try:
            if ser.is_open:
                ser.write(b'STOP\n')
                time.sleep(0.1)
        except (serial.SerialException, OSError):
            pass
        running.clear()
        worker.join(timeout=1)
        ser.close()

if __name__ == '__main__':
    main()
