// Signal Bass: one mono saw voice through a resonant lowpass with a filter envelope, the Faust
// twin of Tone.MonoSynth as used by devices/signalBass.ts. "octaves" (filter envelope depth) is
// set per hit by the device: more reds in a beat open the filter further instead of adding notes.
declare name "sonobass";
declare author "sonopolis";
import("stdfaust.lib");

cutoff  = hslider("cutoff", 260, 80, 2000, 1) : si.smoo;
decay   = hslider("decay", 0.6, 0.1, 3, 0.01);
glide   = hslider("glide", 0.04, 0, 0.3, 0.001);
octaves = hslider("octaves", 2.5, 0, 5, 0.01);
gain    = hslider("gain", 0, 0, 1, 0.001);
gate    = button("gate");
// Portamento: one-pole glide toward the new pitch; glide 0 turns it off.
freq    = hslider("freq", 73.4, 20, 1000, 0.01) : si.smooth(ba.tau2pole(glide));

env  = en.adsre(0.01, decay, 0.15, decay * 0.7, gate);
fenv = en.adsre(0.005, 0.3, 0.3, 0.3, gate);
fc   = cutoff * pow(2, octaves * fenv) : min(18000);

process = os.sawtooth(freq) : fi.resonlp(fc, 2, 1) : *(env * gain * 0.5) <: _, _;
