"""Grove EMG V4.1 | python EMG_Live_Plot.py [COM22] [--seconds 30]
Offline: python EMG_Live_Plot.py --file recording.txt
Install: python -m pip install matplotlib pyserial
For electrode use, isolate the board from mains and PC USB. Use standalone
battery power and Bluetooth. These are uncalibrated window statistics.
"""
import argparse
import csv
import json
import math
from collections import deque
from datetime import datetime
from pathlib import Path

import matplotlib.pyplot as plt
from matplotlib.widgets import Button

FIELDS = 'uptime_ms sequence ac_rms_adc adc_min adc_avg adc_max input_voltage_v rail_samples'.split()
DEVICE = 'SH-EMG-001'


def parse(line):
    try:
        d = json.loads(line)
        if d.get('device_id') != DEVICE:
            return None
        if d.get('type') == 'status':
            return ('Running' if d['running'] else 'Stopped') + (
                '   |   Bluetooth connected' if d.get('bluetooth_connected') else '   |   USB')
        if d.get('type') != 'measurement' or d.get('mode') != 'RAW_ADC':
            return None
        values = {**d, **d['measurements']}
        row = [float(values[k]) for k in FIELDS]
        if all(math.isfinite(v) for v in row):
            return row
    except (ValueError, KeyError, AttributeError, TypeError, OverflowError):
        pass
    return None


class Plot:
    def __init__(self, seconds, offline=False):
        self.rows = deque()
        self.seconds = seconds
        self.offline = offline
        self.origin = None
        self.fig, self.axes = plt.subplots(3, 1, sharex=True, figsize=(10, 7.6))
        self.fig.canvas.manager.set_window_title('Grove EMG | SH-EMG-001')
        self.fig.subplots_adjust(left=.11, right=.96, bottom=.18, top=.83, hspace=.51)
        self.fig.text(.065,.94,'Forearm EMG',weight='bold',fontsize=19,color='#16344a')
        self.fig.text(.065,.90,'SH-EMG-001    /    V4.1    /    Window summaries    /    Uncalibrated',color='#466479')
        self.state = self.fig.text(.065,.052 if offline else .026,'Waiting for data',color='#365368')
        self.values = []
        self.lines = []
        for ax, label, color in zip(self.axes,
                ['AC RMS  (ADC counts)', 'ADC counts  /  mean and min–max range', 'GPIO35 voltage  (V)'],
                ['#007e77','#305cad','#b25419']):
            ax.set_title(label, loc='left',size=11,weight='bold',color='#16344a')
            ax.grid(True,color='#dae5ec',lw=.7)
            ax.set_axisbelow(True)
            ax.spines[['top','right','left','bottom']].set_visible(False)
            ax.tick_params(length=0,colors='#536e81',labelsize=9)
            self.values.append(ax.text(1,1.06,'',ha='right',transform=ax.transAxes,color=color,weight='bold'))
            self.lines.append(ax.plot([],[],color=color,lw=1.7,marker='.',ms=4)[0])
        self.band = None
        self.axes[-1].set_xlabel('Elapsed time (seconds)',color='#466479')
        self.axes[-1].set_xlim(0, seconds)
        self.buttons = []

    def add(self, row):
        if self.rows and row[0] < self.rows[-1][0]:
            self.rows.clear()
            self.origin = None
        if self.origin is None:
            self.origin = row[0]
        self.rows.append(row)
        while not self.offline and row[0]-self.rows[0][0] > 1000*self.seconds:
            self.rows.popleft()

    def draw(self):
        if not self.rows:
            return
        data = []
        for r in self.rows:
            if data and (r[1] != data[-1][1]+1 or r[0]-data[-1][0] > 600):
                data.append([(r[0]+data[-1][0])/2]+[math.nan]*7)
            data.append(r)
        ms, seq, rms, low, avg, high, volts, rails = zip(*data)
        x = [(m-self.origin)/1000 for m in ms]
        end = max(1,x[-1]) if self.offline else max(self.seconds,x[-1])
        self.axes[-1].set_xlim(0 if self.offline else end-self.seconds,end)
        if self.band is not None:
            self.band.remove()
        self.band = self.axes[1].fill_between(x,low,high,color='#719eea',alpha=.32)
        for line,y in zip(self.lines,(rms,avg,volts)):
            line.set_data(x,y)
        self.axes[0].set_ylim(0,max(25,max(rms)*1.15))
        self.axes[1].set_ylim(min(low)-25,max(high)+25)
        self.axes[2].set_ylim(max(0,min(volts)-.04),max(volts)+.04)
        self.values[0].set_text(f'{rms[-1]:.2f}')
        self.values[1].set_text(f'{low[-1]:.0f} – {high[-1]:.0f}')
        self.values[2].set_text(f'{volts[-1]:.3f} V')
        self.fig.canvas.draw_idle()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('port', nargs='?')
    p.add_argument('--file',type=Path,help='Saved JSON lines or a CSV from this program')
    p.add_argument('--seconds',type=int,default=30)
    p.add_argument('--png',type=Path,help='Save offline graph instead of opening a window')
    args = p.parse_args()
    if args.seconds < 1:
        p.error('Use a positive window length.')
    if args.file:
        view = Plot(args.seconds,True)
        with args.file.open(encoding='utf-8-sig',errors='replace') as f:
            if args.file.suffix.lower()=='.csv':
                for d in csv.DictReader(f):
                    view.add([float(d[k]) for k in FIELDS])
            else:
                for line in f:
                    row = parse(line)
                    if isinstance(row,list):
                        view.add(row)
        if not view.rows:
            p.error('No complete SH-EMG-001 RAW_ADC measurements found.')
        view.state.set_text(f'Saved recording    |    {len(view.rows)} windows    |    {sum(r[-1] for r in view.rows):.0f} near-rail samples')
        view.draw()
        if args.png:
            view.fig.savefig(args.png,dpi=160)
        else:
            plt.show()
        return

    import serial
    from serial.tools.list_ports import comports
    port = args.port
    if not port:
        for dev in sorted(comports()):
            print(dev.device, dev.description)
        port = input('Outgoing Bluetooth port for SH-EMG-001 (e.g. COM22): ').strip()
    if port.isdigit():
        port = 'COM'+port
    try:
        link = serial.Serial(port,115200,timeout=0,write_timeout=1)
    except (OSError,ValueError) as e:
        p.error(f'{e}\nCheck the outgoing Bluetooth COM port and close other serial terminals.')
    with link:
        view = Plot(args.seconds)
        path = Path.cwd()/datetime.now().strftime('EMG_%Y%m%d_%H%M%S_%f.csv')
        print('Recording to',path,flush=True)
        with path.open('x',newline='',encoding='utf-8') as f:
            writer = csv.writer(f)
            writer.writerow(FIELDS)
            buf = bytearray()
            def send(command):
                try:
                    link.write((command+'\n').encode('ascii'))
                    view.state.set_text(f'{port}    |    {command} sent')
                except OSError as exc:
                    view.state.set_text('Write failed. Check the Bluetooth connection.')
                    print(exc)
                view.fig.canvas.draw_idle()

            def tick():
                try:
                    buf.extend(link.read(min(link.in_waiting,65536)))
                except OSError as exc:
                    view.state.set_text('Disconnected. Close this window and reconnect.')
                    print(exc)
                    view.fig.canvas.draw_idle()
                    return False
                changed = False
                while b'\n' in buf:
                    line,_,rest = buf.partition(b'\n')
                    buf[:] = rest
                    row = parse(line)
                    if isinstance(row,str):
                        view.state.set_text(port+'    |    '+row)
                        view.fig.canvas.draw_idle()
                    elif isinstance(row,list):
                        writer.writerow(row)
                        view.add(row)
                        view.state.set_text(f'{port}   |   Sequence {row[1]:.0f}   |   Near-rail samples {row[-1]:.0f}   |   CSV recording')
                        changed = True
                if len(buf)>65536:
                    buf.clear()
                if changed:
                    f.flush()
                    view.draw()

            for i,cmd in enumerate(('START','STOP','READ','STATUS')):
                button = Button(view.fig.add_axes([.11+.218*i,.068,.19,.048]),cmd,
                                color='#e4f1f3',hovercolor='#b7e3de')
                button.on_clicked(lambda event,c=cmd:send(c))
                view.buttons.append(button)
            timer = view.fig.canvas.new_timer(interval=100)
            timer.add_callback(tick)
            timer.start()
            send('STATUS')
            try:
                plt.show()
            finally:
                timer.stop()
                try:
                    link.write(b'STOP\n')
                except OSError:
                    pass


if __name__ == '__main__':
    main()
