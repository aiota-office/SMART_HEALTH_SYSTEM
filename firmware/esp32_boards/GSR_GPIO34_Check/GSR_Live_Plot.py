"""Grove GSR / original ESP32. pip install pyserial matplotlib
python GSR_Live_Plot.py [COM19] [--seconds 20]  or  python GSR_Live_Plot.py --demo
Close other terminals using the same port. The device starts only on Start.
"""
import argparse
import json
import math
import time
from collections import deque
import matplotlib.pyplot as plt
from matplotlib.widgets import Button
from matplotlib.ticker import MaxNLocator

# Actual 50-sample windows supplied by the user, sequences 273-283.
DEMO = [(1428.96,1418,1456,1.3071),(1430.02,1424,1440,1.3080),
        (1426.38,1423,1431,1.3063),(1424.10,1421,1434,1.3037),
        (1421.26,1405,1430,1.3024),(1412,1407,1422,1.2937),
        (1408.14,1399,1415,1.2911),(1405.66,1399,1414,1.2886),
        (1401.86,1394,1423,1.2853),(1395.02,1387,1408,1.2808),
        (1390.24,1383,1395,1.2764)]
INK, TEAL, BLUE = '#173450', '#00796e', '#2859b2'

class Plot:
    def __init__(self, port=None, seconds=20):
        self.port, self.seconds = port, seconds
        self.rows = deque(maxlen=30000)
        self.buf = bytearray()
        self.last = None
        self.last_rx = None
        self.running = False
        self.disconnected = False
        self.fig, (self.ax,self.vax) = plt.subplots(2,1,figsize=(11,7),sharex=True)
        f=self.fig
        f.canvas.manager.set_window_title('Grove GSR | Smart Health')
        f.set_facecolor('#f3f7fa')
        f.subplots_adjust(left=.105,right=.96,top=.78,bottom=.22,hspace=.22)
        f.text(.055,.921,'Grove GSR',fontsize=21,weight='bold',color=INK)
        f.text(.95,.93,port.port+'  /  115200' if port else 'REPLAY  /  273–283',
               ha='right',fontsize=11,color=TEAL,weight='bold')
        self.metrics=f.text(.055,.851,'Waiting for readings',fontsize=13,color=INK)
        self.info=f.text(.055,.09,'Allow ESP32 to boot, then click Start.',color=INK,fontsize=10)
        f.text(.055,.036,'Raw sensor output   /   Calibration unvalidated   /   Educational use only',color='#536878',fontsize=9)
        for ax,label in [(self.ax,'ADC counts'),(self.vax,'Voltage (V)')]:
            ax.set_ylabel(label,color=INK)
            ax.grid(color='#e3ebf1')
            ax.tick_params(colors='#42596d')
            ax.ticklabel_format(style='plain',axis='y',useOffset=False)
            ax.yaxis.set_major_locator(MaxNLocator(5))
            for edge in ax.spines.values(): edge.set_visible(False)
        self.ax.set_xlim(0,seconds)
        self.vax.set_xlabel('Elapsed time (s)')
        self.line,=self.ax.plot([],[],color=TEAL,lw=2,marker='.',ms=5,label='Mean')
        self.volts,=self.vax.plot([],[],color=BLUE,lw=2,marker='.',ms=5)
        self.band=None
        self.ax.set_title('Mean ADC with shaded minimum–maximum range',fontsize=10,loc='left',color=INK)
        self.buttons=[]
        if port:
            for i,cmd in enumerate(['Start','Stop','Read','Status']):
                b=Button(f.add_axes([.57+i*.102,.054,.09,.065]),cmd,color='#dce9f2',hovercolor='#b4ddd9')
                b.on_clicked(lambda event,c=cmd:self.send(c.upper()))
                self.buttons.append(b)
            self.timer=f.canvas.new_timer(interval=90)
            self.timer.add_callback(self.poll)
            self.timer.start()
            f.canvas.mpl_connect('close_event',self.close)
        else:
            for i,(a,lo,hi,v) in enumerate(DEMO):
                self.accept(dict(type='measurement',sensor='GROVE_GSR',uptime_ms=233411+i*219,
                    gsr_adc=a,adc_min=lo,adc_max=hi,sensor_output_v=v,rail_samples=0,
                    samples=50,gpio=34,status='RAW_ACQUISITION'))
            self.draw()
            self.info.set_text('Recorded data   /   11 windows, 550 samples   /   No serial connection')

    def send(self,cmd):
        if self.disconnected: return
        try:
            self.port.write((cmd+'\n').encode('ascii'))
            if cmd=='START':
                self.running=True
                self.last_rx=time.monotonic()
            if cmd=='STOP': self.running=False
            self.info.set_text(cmd+' sent')
        except OSError as e: self.fail(e)
        self.fig.canvas.draw_idle()

    def fail(self,e):
        self.disconnected=True
        self.timer.stop()
        self.info.set_text('Serial connection lost. Reconnect and reopen the plot.')
        print(e)
        self.fig.canvas.draw_idle()

    def accept(self,d):
        if not isinstance(d,dict): return False
        if d.get('type')!='measurement':
            if d.get('type') in ('ack','status','error','diagnostic'):
                if 'running' in d: self.running=bool(d['running'])
                if d.get('command')=='STOP': self.running=False
                self.info.set_text(str(d.get('message') or d.get('command') or d.get('result') or
                    ('Running' if self.running else 'Stopped'))+'   /   '+str(d.get('device_id','SH-GSR-001')))
                self.fig.canvas.draw_idle()
            return False
        if d.get('sensor')!='GROVE_GSR': return False
        stamp=int(d['uptime_ms'])
        a,lo,hi=[float(d[k]) for k in ('gsr_adc','adc_min','adc_max')]
        if not 0<=lo<=a<=hi<=4095: return False
        v=float(d['sensor_output_v']) if d.get('sensor_output_v') is not None else math.nan
        if d.get('rail_samples',0): v=math.nan
        key=(d.get('gpio',34),d.get('attenuation_db',11))
        if self.last is None or stamp<=self.last or key!=self.key:
            self.rows.clear()
            self.origin=stamp
        self.key=key
        x=(stamp-self.origin)/1000
        if self.rows and stamp-self.last>800: self.rows.append((x-.001,)+(math.nan,)*4)
        self.last=stamp
        self.rows.append((x,a,lo,hi,v))
        while self.rows[0][0]<x-self.seconds: self.rows.popleft()
        self.last_rx=time.monotonic()
        vs=f'{v:.4f} V' if math.isfinite(v) else 'Voltage unavailable'
        self.metrics.set_text(f'GPIO {key[0]}     |     ADC {a:.2f}     |     {vs}     |     Rail samples {d.get("rail_samples",0)}/{d.get("samples",50)}')
        bt='connected' if d.get('bluetooth_connected') else 'offline'
        self.info.set_text(f'{d.get("status","RAW")}   /   {key[1]} dB   /   Bluetooth {bt}')
        self.info.set_color('#ab4219' if not math.isfinite(v) else TEAL)
        return True

    def draw(self):
        t,a,lo,hi,v=zip(*self.rows)
        self.line.set_data(t,a)
        self.volts.set_data(t,v)
        if self.band is not None: self.band.remove()
        self.band=self.ax.fill_between(t,lo,hi,color=TEAL,alpha=.16)
        right=max(self.seconds if self.port else 2.2,t[-1])
        self.ax.set_xlim(max(0,right-self.seconds) if self.port else 0,right)
        for ax,values,pad,maximum in [(self.ax,lo+hi,10,4095),(self.vax,v,.005,3.3)]:
            good=[z for z in values if math.isfinite(z)]
            if good:
                low,high=min(good),max(good)
                margin=max(pad,(high-low)*.15)
                ax.set_ylim(low-margin,high+margin)
            else: ax.set_ylim(0,maximum)
        self.fig.canvas.draw_idle()

    def poll(self):
        try:
            self.buf.extend(self.port.read(min(self.port.in_waiting,65536)))
        except OSError as e:
            self.fail(e)
            return
        dirty=False
        while b'\n' in self.buf:
            line,_,self.buf=self.buf.partition(b'\n')
            try: dirty=self.accept(json.loads(line)) or dirty
            except (ValueError,KeyError,TypeError,OverflowError): continue
        if len(self.buf)>16384: self.buf.clear()
        if dirty: self.draw()
        elif self.running and self.last_rx and time.monotonic()-self.last_rx>3:
            self.info.set_text('No new readings. Check the port and click Start again.')
            self.last_rx=None
            self.fig.canvas.draw_idle()

    def close(self,event=None):
        self.timer.stop()
        try:
            if self.port.is_open and self.running: self.port.write(b'STOP\n')
        except OSError: pass
        finally: self.port.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('port',nargs='?',default='COM19')
    parser.add_argument('--seconds',type=int,default=20)
    parser.add_argument('--demo',action='store_true')
    args=parser.parse_args()
    if args.seconds<1: parser.error('Use a positive time window')
    port=None
    if not args.demo:
        import serial
        try: port=serial.Serial(args.port,115200,timeout=0,write_timeout=.5)
        except serial.SerialException as e:
            raise SystemExit(f'{e}\nClose Serial Monitor and check the port using python -m serial.tools.list_ports')
    app=Plot(port,args.seconds)
    plt.show()
