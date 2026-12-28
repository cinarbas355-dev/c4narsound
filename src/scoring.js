function monoSamples(buffer) {
  const channels = buffer.numberOfChannels;
  const length = buffer.length;
  const mono = new Float32Array(length);
  for (let channel = 0; channel < channels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < length; i++) mono[i] += data[i] / channels;
  }
  return mono;
}

function envelope(samples, sampleRate, bins = 40) {
  const frames = Math.max(1, Math.ceil(samples.length / (sampleRate * .025)));
  const values = new Float32Array(frames);
  for (let frame = 0; frame < frames; frame++) {
    const start = Math.floor(frame * sampleRate * .025);
    const end = Math.min(samples.length, start + Math.floor(sampleRate * .025));
    let sum = 0;
    for (let i = start; i < end; i++) sum += samples[i] * samples[i];
    values[frame] = Math.sqrt(sum / Math.max(1, end - start));
  }
  let peak = 0;
  for (const value of values) peak = Math.max(peak, value);
  const floor = Math.max(.004, peak * .075);
  let onset = values.findIndex(value => value > floor);
  if (onset < 0) onset = values.length;
  let offset = values.length - 1;
  while (offset > onset && values[offset] <= floor) offset--;
  const active = values.slice(onset, offset + 1);
  let activity = 0;
  for (const value of active) if (value > floor) activity++;
  return { values, peak, floor, onset: onset * .025, activeDuration: Math.max(0, (offset - onset + 1) * .025), activityRatio: activity / Math.max(1, active.length), bins: normalizeBins(values, onset, offset, bins) };
}

function normalizeBins(values, onset, offset, count) {
  const out = new Float32Array(count);
  const span = Math.max(1, offset - onset + 1);
  for (let bin = 0; bin < count; bin++) {
    const start = onset + Math.floor(bin / count * span);
    const end = Math.max(start + 1, onset + Math.floor((bin + 1) / count * span));
    let max = 0;
    for (let i = start; i < Math.min(offset + 1, end); i++) max = Math.max(max, values[i]);
    out[bin] = max;
  }
  const peak = Math.max(...out, .0001);
  for (let i = 0; i < out.length; i++) out[i] /= peak;
  return out;
}

function pitchTrack(samples, sampleRate, active) {
  const window = 2048;
  const hop = 1024;
  const minLag = Math.floor(sampleRate / 520);
  const maxLag = Math.min(Math.floor(sampleRate / 70), window - 4);
  const track = [];
  let voiced = 0;
  let clear = 0;
  for (let start = 0; start + window < samples.length; start += hop) {
    const center = (start + window / 2) / sampleRate;
    if (center < active.onset || center > active.onset + active.activeDuration) continue;
    let energy = 0;
    for (let i = 0; i < window; i++) energy += samples[start + i] * samples[start + i];
    const rms = Math.sqrt(energy / window);
    if (rms < Math.max(.008, active.peak * .06)) continue;
    let bestLag = 0;
    let best = 0;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let corr = 0;
      let left = 0;
      let right = 0;
      for (let i = 0; i < window - lag; i += 2) {
        const a = samples[start + i];
        const b = samples[start + i + lag];
        corr += a * b; left += a * a; right += b * b;
      }
      corr /= Math.sqrt(Math.max(1e-10, left * right));
      if (corr > best) { best = corr; bestLag = lag; }
    }
    if (bestLag && best > .26) {
      track.push({ time: center, hz: sampleRate / bestLag, clarity: best });
      voiced++;
      if (best > .48) clear++;
    }
  }
  const semitones = track.map(point => 12 * Math.log2(point.hz / 220));
  const mean = semitones.reduce((sum, value) => sum + value, 0) / Math.max(1, semitones.length);
  const spread = Math.sqrt(semitones.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, semitones.length));
  return { track, voiced, clearRatio: clear / Math.max(1, voiced), spread };
}

function contourScore(reference, attempt) {
  if (reference.track.length < 3 || attempt.track.length < 3) return 12;
  const count = 18;
  let error = 0;
  let used = 0;
  for (let i = 0; i < count; i++) {
    const at = i / (count - 1);
    const r = reference.track[Math.min(reference.track.length - 1, Math.round(at * (reference.track.length - 1)))];
    const a = attempt.track[Math.min(attempt.track.length - 1, Math.round(at * (attempt.track.length - 1)))];
    const delta = Math.abs(12 * Math.log2(a.hz / r.hz));
    error += Math.min(18, delta); used++;
  }
  return Math.round(Math.max(0, 100 - error / Math.max(1, used) * 12));
}

function rhythmScore(reference, attempt) {
  let error = 0;
  for (let i = 0; i < reference.bins.length; i++) error += Math.abs(reference.bins[i] - attempt.bins[i]);
  return Math.round(Math.max(0, 100 - error / reference.bins.length * 85));
}

function timingScore(reference, attempt) {
  const onsetDelta = Math.abs(reference.onset - attempt.onset);
  const durationRatio = attempt.activeDuration / Math.max(.25, reference.activeDuration);
  const durationError = Math.abs(Math.log(Math.max(.12, durationRatio)));
  return Math.round(Math.max(0, 100 - onsetDelta * 65 - durationError * 28));
}

export async function scoreTake(referenceBuffer, takeBuffer) {
  const refSamples = monoSamples(referenceBuffer);
  const takeSamples = monoSamples(takeBuffer);
  const reference = envelope(refSamples, referenceBuffer.sampleRate);
  const attempt = envelope(takeSamples, takeBuffer.sampleRate);
  const refPitch = pitchTrack(refSamples, referenceBuffer.sampleRate, reference);
  const takePitch = pitchTrack(takeSamples, takeBuffer.sampleRate, attempt);
  const pitch = contourScore(refPitch, takePitch);
  const rhythm = rhythmScore(reference, attempt);
  const timing = timingScore(reference, attempt);
  const hasVoice = takePitch.voiced >= 3 && takePitch.clearRatio >= .22;
  const voiceVariety = Math.min(1, takePitch.spread / 2.3);
  const energyPenalty = attempt.peak < .025 ? .35 : 1;
  const shoutPenalty = !hasVoice ? .3 : (.58 + .42 * voiceVariety);
  const raw = pitch * .42 + rhythm * .34 + timing * .24;
  const score = Math.max(0, Math.min(100, Math.round(raw * energyPenalty * shoutPenalty)));
  return { total: score, pitch: Math.round(pitch * shoutPenalty), rhythm: Math.round(rhythm * energyPenalty * shoutPenalty), timing: Math.round(timing * energyPenalty * shoutPenalty), voiceQuality: hasVoice ? Math.round(50 + voiceVariety * 50) : 0 };
}
