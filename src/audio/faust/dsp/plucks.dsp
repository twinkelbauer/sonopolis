// Kind Plucks: three voice banks in one worklet, one timbre per traffic light kind
// (devices/kindPlucks.ts): cars = Karplus-Strong string ("c<i>"), bikes = glassy FM bell ("b<i>"),
// pedestrians = bright FM chime ("h<i>"), plus one noise tick for amber ("tick/gate").
// Per-voice params are freq/gate/gain/pan; "length" scales every envelope, like the device's knob.
declare name "sonoplucks";
declare author "sonopolis";
import("stdfaust.lib");

NC = 6; // car voices
NB = 4; // bike voices
NH = 4; // pedestrian voices

length = hslider("length", 1, 0.3, 3, 0.01);
tick   = hslider("tick", 0.03, 0, 1, 0.001);

// Same shape as Tone.FMSynth: carrier + modulator * freq * index * modulation envelope.
fmvoice(freq, gate, gain, pan, harm, index, d, md, r, mr) =
  os.osc(freq + os.osc(freq * harm) * freq * index * menv) * env * gain : sp.panner(pan)
with {
  env  = en.adsre(0.002, d, 0, r, gate);
  menv = en.adsre(0.002, md, 0, mr, gate);
};

// Plucked string: a short noise burst into a delay line with damped feedback (Karplus-Strong).
car(i) = (burst : + ~ (de.fdelay(4096, ma.SR / freq - 1) : fi.lowpass(1, 2600) : *(0.95))) * gain : sp.panner(pan)
with {
  freq  = hslider("c%i/freq", 110, 20, 2000, 0.01);
  gate  = button("c%i/gate");
  gain  = hslider("c%i/gain", 0, 0, 1, 0.001);
  pan   = hslider("c%i/pan", 0.5, 0, 1, 0.001);
  burst = no.noise * en.ar(0.001, 0.004, gate);
};

bell(i) = fmvoice(freq, gate, gain, pan, 5, 3, 0.5 * length, 0.2 * length, 0.5 * length, 0.3 * length)
with {
  freq = hslider("b%i/freq", 440, 20, 8000, 0.01);
  gate = button("b%i/gate");
  gain = hslider("b%i/gain", 0, 0, 1, 0.001);
  pan  = hslider("b%i/pan", 0.5, 0, 1, 0.001);
};

chime(i) = fmvoice(freq, gate, gain, pan, 7.01, 5, 2.5 * length, 1 * length, 2.5 * length, 1 * length)
with {
  freq = hslider("h%i/freq", 880, 20, 12000, 0.01);
  gate = button("h%i/gate");
  gain = hslider("h%i/gain", 0, 0, 1, 0.001);
  pan  = hslider("h%i/pan", 0.5, 0, 1, 0.001);
};

// Amber: a 30 ms hiss above 6.5 kHz.
tickv = no.noise * en.ar(0.001, 0.03, button("tick/gate")) : fi.highpass(2, 6500) : *(tick * 0.6) <: _, _;

process = (par(i, NC, car(i)), par(i, NB, bell(i)), par(i, NH, chime(i)), tickv) :> _, _ : *(0.4), *(0.4);
