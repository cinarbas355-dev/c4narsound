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

function rhythmScore(reference, attempt) {
  let error = 0;
  for (let i = 0; i < reference.bins.length; i++) error += Math.abs(reference.bins[i] - attempt.bins[i]);
  return Math.round(Math.max(0, 100 - error / reference.bins.length * 85));
}

function rhythmVariation(bins) {
  const mean = bins.reduce((sum, value) => sum + value, 0) / Math.max(1, bins.length);
  const variance = bins.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, bins.length);
  return Math.sqrt(variance) / Math.max(.08, mean);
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
  const rhythm = rhythmScore(reference, attempt);
  const timing = timingScore(reference, attempt);
  const refVariation = rhythmVariation(reference.bins);
  const takeVariation = rhythmVariation(attempt.bins);
  const shapeMatch = refVariation < .12 ? 1 : Math.max(.18, Math.min(1, .18 + takeVariation / Math.max(.15, refVariation) * .82));
  const energyPenalty = attempt.activeDuration < .08 || attempt.peak < .004 ? 0 : attempt.peak < .03 ? .7 : 1;
  const rhythmFinal = Math.round(rhythm * shapeMatch * energyPenalty);
  const timingFinal = Math.round(timing * energyPenalty);
  const total = Math.max(0, Math.min(100, Math.round(rhythmFinal * .8 + timingFinal * .2)));
  return {
    total,
    rhythm: rhythmFinal,
    timing: timingFinal
  };
}
