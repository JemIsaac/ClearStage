// Song tempo for auto mix: beats per minute, where the beats fall (at the start and near the end),
// and where the sound really starts and stops (ignoring silence). Works on a decoded AudioBuffer.
// Takes short breaks while it works so the screen stays smooth.
(function (root) {
  const pause = () => new Promise(r => setTimeout(r, 0));
  async function beatInfo(buf) {
    const sr = buf.sampleRate, hop = 256, ch0 = buf.getChannelData(0), ch1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : ch0;
    const n = Math.floor(ch0.length / hop), env = new Float32Array(n);
    for (let i = 0; i < n; i++) { let e = 0; const o = i * hop; for (let j = 0; j < hop; j += 2) { const v = (ch0[o + j] + ch1[o + j]) * 0.5; e += v * v; } env[i] = Math.sqrt(e / (hop / 2)); }
    const fps = sr / hop, db = v => 20 * Math.log10(v + 1e-6);
    let peak = 0; for (let i = 0; i < n; i++) if (env[i] > peak) peak = env[i];
    const floor = db(peak) - 36;
    let first = 0; while (first < n && db(env[first]) < floor) first++;
    let last = n - 1; while (last > first && db(env[last]) < floor) last--;
    // Onset strength (how suddenly it gets louder)
    const on = new Float32Array(n); for (let i = 1; i < n; i++) { const d = Math.log(env[i] + 1e-4) - Math.log(env[i - 1] + 1e-4); on[i] = d > 0 ? d : 0; }
    const tempoIn = async (a, b) => {
      a = Math.max(1, a); b = Math.min(n, b); if (b - a < fps * 8) return null;
      const minLag = Math.floor(fps * 60 / 180), maxLag = Math.ceil(fps * 60 / 70); let best = 0, bestLag = 0; const sc = [];
      for (let lag = minLag; lag <= maxLag; lag++) { let s = 0; for (let i = a; i + lag < b; i++) s += on[i] * on[i + lag]; const bpm = 60 * fps / lag; s *= Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120) / 0.9, 2)); sc[lag] = s; if (s > best) { best = s; bestLag = lag; } }
      if (!bestLag) return null;
      const y0 = sc[bestLag - 1] || 0, y2 = sc[bestLag + 1] || 0, den = y0 - 2 * best + y2;
      const lag0 = den ? bestLag + 0.5 * (y0 - y2) / den : bestLag; // finer than one frame
      // Fine-tune the beat length and where the beats fall together, so the grid stays on the beat for the whole minute
      const at = x => { const i = Math.floor(x), f = x - i; return (on[i] || 0) * (1 - f) + (on[i + 1] || 0) * f; };
      const comb = (lag, o) => { let s = 0; for (let k = a + o; k < b; k += lag) s += at(k) + 0.5 * (at(k - 1) + at(k + 1)); return s; };
      let best2 = -1, lag = lag0, bo = 0;
      for (let q = -40; q <= 40; q++) { if (q % 8 === 0) await pause(); const L = lag0 * (1 + q * 0.00025); for (let o = 0; o < L; o += 0.25) { const v = comb(L, o); if (v > best2) { best2 = v; lag = L; bo = o; } } }
      return { bpm: 60 * fps / lag, beat: (a + bo) / fps };
    };
    const head = await tempoIn(first, first + Math.round(fps * 60)); await pause(); const tail = await tempoIn(last - Math.round(fps * 60), last);
    const r2 = v => Math.round(v * 1000) / 1000;
    return { bpm: head ? Math.round(head.bpm * 10) / 10 : 0, beat: head ? r2(head.beat) : 0, tailBpm: tail ? Math.round(tail.bpm * 10) / 10 : 0, tailBeat: tail ? r2(tail.beat) : 0, start: r2(first / fps), end: r2((last + 1) / fps) };
  }
  const api = { beatInfo };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.BPTempo = api;
})(typeof window !== 'undefined' ? window : globalThis);
