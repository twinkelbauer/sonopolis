// Signal Bells: a bank of FM bell voices plus a bank of soft plucks, one AudioWorklet.
//
// Faust's own polyphony makes only freq/gate/gain per voice, so pan would be shared. Instead each
// voice is spelled out with par() and gets its own freq, gate, gain and pan under "b<i>/…" and
// "p<i>/…"; the TypeScript side allocates voices (voiceAlloc.ts) and sets those paths with a time.
// Timbre knobs (harm, index, decay) are shared, like Tone's FMSynth settings were.
declare name "sonobell";
declare author "sonopolis";
import("stdfaust.lib");

NB = 16; // bell voices
NP = 8;  // amber pluck voices

harm  = hslider("harm", 3.01, 0.5, 8, 0.01) : si.smoo;
index = hslider("index", 8, 0, 30, 0.1) : si.smoo;
decay = hslider("decay", 1.2, 0.05, 6, 0.01);

// Same shape as Tone.FMSynth: carrier frequency + modulator * freq * index * modulation envelope.
bell(i) = os.osc(freq + os.osc(freq * harm) * freq * index * menv) * env * gain : sp.panner(pan)
with {
  freq = hslider("b%i/freq", 440, 20, 12000, 0.01);
  gate = button("b%i/gate");
  gain = hslider("b%i/gain", 0, 0, 1, 0.001);
  pan  = hslider("b%i/pan", 0.5, 0, 1, 0.001);
  env  = en.adsre(0.002, decay, 0, decay * 0.5, gate);
  menv = en.adsre(0.002, decay * 0.6, 0, decay * 0.5, gate);
};

// Triangle pluck with a fixed short envelope, for amber / red-amber in follow mode.
pluck(i) = os.triangle(freq) * en.adsre(0.003, 0.25, 0, 0.2, gate) * gain : sp.panner(pan)
with {
  freq = hslider("p%i/freq", 440, 20, 12000, 0.01);
  gate = button("p%i/gate");
  gain = hslider("p%i/gain", 0, 0, 1, 0.001);
  pan  = hslider("p%i/pan", 0.5, 0, 1, 0.001);
};

// Voices sum without scaling in Faust, so trim for a handful ringing at once (the master
// compressor catches bursts). 0.4 puts one bell at velocity 0.9 near Tone's FMSynth level.
process = (par(i, NB, bell(i)), par(i, NP, pluck(i))) :> _, _ : *(0.4), *(0.4);
