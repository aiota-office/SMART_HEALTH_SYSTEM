"""BioAmp GPIO34 / SH-EXG-001, Python 3.9+.
Install: python -m pip install numpy matplotlib pyserial
Live: python EEG_Live_Plot.py COM22  (replace with the outgoing Bluetooth port)
Replay: python EEG_Live_Plot.py --file recording.jsonl
With electrodes attached use battery-only Bluetooth, no USB or chargers.
Raw educational data. The spectrum includes artifacts. No clinical inference.
"""
import argparse, csv, json, queue, threading, time
from datetime import datetime
from pathlib import Path
import numpy as np

FS = 250
def phase(t):
    return "Eyes open" if int(t // 10) % 2 == 0 else "Eyes closed"

def spectrum(y):
    # Rectangular FFT with mean removed. Double positive bins except Nyquist.
    n = len(y)
    if n < FS:
        return None
    f = np.fft.rfftfreq(n, 1/FS)
    p = abs(np.fft.rfft(y - np.mean(y)))**2 / n**2
    p[1:(-1 if n % 2 == 0 else None)] *= 2
    i = np.argmin(abs(f-50))
    pct = 100*p[i]/p.sum() if p.sum() else None
    return f, p, pct

def reader(port, events, done):
    import serial
    try:
        with serial.Serial(port, 115200, timeout=.2, write_timeout=2) as dev:
            try:
                time.sleep(1.5)
                dev.reset_input_buffer()
                buf = bytearray()
                def get():
                    buf.extend(dev.read_until(b'\n', 8192))
                    if len(buf)>16384:
                        buf.clear()
                        events.put(('bad',None))
                        return
                    if not buf.endswith(b'\n'):
                        return
                    raw = bytes(buf)
                    buf.clear()
                    try:
                        obj = json.loads(raw)
                        if isinstance(obj,dict):
                            return obj
                    except (ValueError,UnicodeError):
                        pass
                    events.put(('bad',None))
                for cmd, expected in [('EEG','MODE_SELECTED_SEND_START'),('START','STARTED')]:
                    dev.write((cmd+'\n').encode())
                    deadline = time.monotonic()+6
                    while not done.is_set():
                        if time.monotonic()>deadline:
                            raise RuntimeError('No '+cmd+' acknowledgement. Check Bluetooth port and GPIO34 firmware.')
                        r = get()
                        if not r or r.get('device_id')!='SH-EXG-001':
                            continue
                        if r.get('type')=='error':
                            raise RuntimeError(str(r))
                        if r.get('message')==expected and r.get('mode')=='EEG':
                            break
                    if done.is_set():
                        return
                last = time.monotonic()
                while not done.is_set():
                    r = get()
                    if r and r.get('type')=='measurement':
                        events.put(('data',r))
                        last = time.monotonic()
                    if time.monotonic()-last>5:
                        raise RuntimeError('No measurement for 5 seconds. Check the Bluetooth connection.')
            finally:
                dev.write(b'STOP\n')
    except Exception as e:
        events.put(('error',str(e)))

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('port',nargs='?')
    ap.add_argument('--file',type=Path,help='Replay JSON lines from a .txt or .jsonl')
    ap.add_argument('--seconds',type=int,default=40,choices=range(1,601),metavar='1-600')
    ap.add_argument('--out',type=Path,default=Path.home()/'EEG_Recordings')
    ap.add_argument('--no-gui',action='store_true')
    args=ap.parse_args()
    if args.file and args.port:
        ap.error('Choose either a serial port or a recording.')
    if not args.file:
        from serial.tools import list_ports
        if not args.port:
            for p in list_ports.comports():
                print(p.device, p.description)
            args.port=input('Outgoing Bluetooth COM port for SH-EXG-001: ').strip()
        if not args.port:
            ap.error('Port required')
        print('Use standalone battery power. Disconnect USB and chargers before wearing electrodes.')
        print('Alternate eyes open and closed every 10 s. Start with eyes open.')
    import matplotlib
    if args.no_gui:
        matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    folder=args.out/datetime.now().strftime('%Y%m%d_%H%M%S_%f')
    folder.mkdir(parents=True)
    print('Saving in',folder)
    fig,(ax,bx)=plt.subplots(2,1,figsize=(11,7))
    fig.subplots_adjust(top=.81,bottom=.12,hspace=.53,left=.1,right=.97)
    title=fig.suptitle('Opening recording' if args.file else 'Connecting to SH-EXG-001',fontsize=17,weight='bold')
    info=fig.text(.5,.88,'',ha='center',fontsize=10)
    fig.text(.5,.027,'Raw GPIO34 samples   |   Uncalibrated   |   Timing within packets is approximate',ha='center',color='#486275')
    if not args.no_gui:
        plt.show(block=False)
    times=[]; values=[]; segments=[]
    stats=dict(packets=0,invalid_lines=0,sequence_gaps=0,timing_gaps=0,missed_samples_est=0,queue_drops=0)
    prev=None; t0=None; segment=0; last_phase=None
    events=queue.Queue(); done=threading.Event(); worker=None
    def draw(final=False):
        if not values:
            return
        t=np.asarray(times); y=np.asarray(values); seg=np.asarray(segments)
        ax.clear(); bx.clear()
        sel=(t>=t[-1]-5) if not final else np.ones(len(t),dtype=bool)
        line=y[sel].astype(float)
        line[np.flatnonzero(np.diff(seg[sel]))+1]=np.nan
        ax.plot(t[sel],line,lw=.85,color='#00786d')
        bad=sel & ((y<=5)|(y>=4090))
        ax.scatter(t[bad],y[bad],color='#d45021',s=9)
        ax.set(xlabel='Elapsed time (s)',ylabel='ADC counts', title='Raw signal  /  orange marks ADC limits')
        # Do not join across gaps when calculating spectral power.
        block=y[seg==seg[-1]]
        if not final:
            block=block[-FS*4:]
        result=spectrum(block)
        label='50 Hz unavailable'
        if result is not None:
            f,p,pct=result
            bx.plot(f,p,color='#225c99',lw=1.1)
            if pct is not None:
                label='Near 50 Hz: %.2f%% of AC power'%pct
        bx.axvline(50,color='#cc5024',ls='--',lw=1)
        bx.set(xlim=(0,125),xlabel='Frequency (Hz)',ylabel='Power (counts squared)',title='Latest continuous segment  /  %.2f s'%(len(block)/FS))
        for a in (ax,bx):
            a.grid(alpha=.2)
        title.set_text(('EEG recording' if final or args.file else phase(t[-1]))+'    |    %.1f s'%(t[-1]+1/FS))
        info.set_text('Samples %d    |    ADC %d to %d    |    Zeros %d    |    Gaps %d    |    %s'%(len(y),y.min(),y.max(),(y==0).sum(),segment,label))
        fig.canvas.draw_idle()
    def replay():
        with args.file.open(encoding='utf-8-sig',errors='replace') as file:
            for s in file:
                if not s.strip(): continue
                try: yield 'data',json.loads(s)
                except ValueError: yield 'bad',None
        yield 'end',None
    if args.file:
        source=replay()
    else:
        worker=threading.Thread(target=reader,args=(args.port,events,done),daemon=True)
        worker.start()
    status='Interrupted'
    next_draw=0
    try:
        with (folder/'raw.jsonl').open('w') as raw, (folder/'samples.csv').open('w',newline='') as file:
            writer=csv.writer(file)
            writer.writerow(['elapsed_s','sequence','index','adc','segment','planned_cue'])
            while True:
                if not args.no_gui and not plt.fignum_exists(fig.number):
                    break
                if args.file:
                    kind,r=next(source)
                else:
                    try: kind,r=events.get(timeout=.04)
                    except queue.Empty: kind,r='wait',None
                    if not args.no_gui:
                        fig.canvas.flush_events()
                if kind=='wait': continue
                if kind=='end':
                    status='Replay finished';break
                if kind=='error':
                    status=r;break
                if kind=='bad' or not isinstance(r,dict):
                    stats['invalid_lines']+=1;continue
                if r.get('type')!='measurement': continue
                try:
                    v=r['samples']; n=len(v); seq=int(r['sequence']); us=int(r['timestamp_us'])
                    missed=int(r.get('missed_samples_est',r.get('missed_samples_total',0)))
                    drops=int(r.get('queue_drops',0))
                    if (r.get('mode')!='EEG' or r.get('sample_rate_hz')!=FS or
                        r.get('gpio',34)!=34 or not n or n!=r['sample_count'] or
                        not all(type(x)==int and 0<=x<=4095 for x in v)):
                        raise ValueError()
                    offsets=r.get('sample_offsets_us')
                    if offsets is None:
                        offsets=np.linspace(0,int(r.get('span_us',(n-1)*4000)),n)
                    if len(offsets)!=n or not np.all(np.isfinite(offsets)) or any(np.diff(offsets)<=0):
                        raise ValueError()
                except (KeyError,ValueError,TypeError,OverflowError):
                    stats['invalid_lines']+=1;continue
                if t0 is None: t0=us
                if prev is not None:
                    if us<=prev[1] or seq<=prev[0]:
                        status='Timestamp or sequence restarted. Recording stopped.';break
                    gap=seq-prev[0]-1
                    stats['sequence_gaps']+=gap
                    timing=abs(us-prev[1]-prev[2]*4000)>2000
                    stats['timing_gaps']+=int(timing)
                    if gap or timing or drops!=prev[4] or missed!=prev[3]: segment+=1
                prev=(seq,us,n,missed,drops)
                stats.update(missed_samples_est=missed,queue_drops=drops)
                stats['packets']+=1
                raw.write(json.dumps(r,separators=(',',':'))+'\n');raw.flush()
                for i,x in enumerate(v):
                    elapsed=(us-t0+offsets[i])/1e6
                    times.append(float(elapsed)); values.append(x); segments.append(segment)
                    cue='' if args.file else phase((us-t0)/1e6+.0005)
                    writer.writerow(['%.6f'%elapsed,seq,i,x,segment,cue])
                file.flush()
                if not args.file:
                    if cue!=last_phase:
                        print(cue,flush=True);last_phase=cue
                    if times[-1]+.006>=args.seconds:
                        status='Timed recording finished';break
                    if not args.no_gui and time.monotonic()>=next_draw:
                        draw();next_draw=time.monotonic()+.18
    except KeyboardInterrupt:
        pass
    finally:
        done.set()
        if worker:
            worker.join(4)
            while not events.empty():
                tag,msg=events.get()
                if tag=='error': print('Serial warning:',msg)
    stats['status']=status
    if values:
        y=np.asarray(values)
        block=y[np.asarray(segments)==segment]
        res=spectrum(block)
        stats.update(samples=len(values),adc_min=min(values),adc_max=max(values),
                     zero_samples=values.count(0),rail_samples=int(((y<=5)|(y>=4090)).sum()),
                     analysis_samples=len(block),nearest_50Hz_bin_percent=None if res is None else res[2])
        draw(True)
        fig.savefig(folder/'EEG_Graph.png',dpi=180)
    report=json.dumps(stats,indent=2)
    print(report)
    (folder/'summary.json').write_text(report,encoding='utf-8')
    if not args.no_gui and values: plt.show()
if __name__=='__main__':
    main()
