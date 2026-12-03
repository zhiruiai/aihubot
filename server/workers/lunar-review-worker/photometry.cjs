'use strict';

// This function is serialized into the sandbox. Keep it independent of Node.
module.exports = function photometry() {
  const times = [0.02, 0.14, 0.26, 0.38, 0.5, 0.62, 0.74, 0.86, 0.98];
  function progress(t) {
    return Math.max(0, Math.min(1, (t - 0.12) / 0.76));
  }
  function measure(pixels, size, phase) {
    const angle = (progress(phase) * Math.PI) / 2;
    const bins = new Uint32Array(256);
    const probes = [];
    const stride = Math.max(1, Math.floor(size / 100));
    for (let y = 0; y < size; y += stride) {
      for (let x = 0; x < size; x += stride) {
        const nx = (2 * x + 1) / size - 1;
        const ny = (2 * y + 1) / size - 1;
        const rr = nx * nx + ny * ny;
        if (rr > 0.99 * 0.99) continue;
        const i = 4 * (y * size + x);
        const luma = Math.round(pixels[i] * 0.213 + pixels[i + 1] * 0.715 + pixels[i + 2] * 0.072);
        const lit = nx * Math.cos(angle) + Math.sqrt(1 - rr) * Math.sin(angle) > 0;
        probes.push([luma, nx >= 0, lit]);
        bins[luma]++;
      }
    }
    let high = 255;
    for (let count = 0; high > 0; high--) {
      count += bins[high];
      if (count >= probes.length * 0.1) break;
    }
    const threshold = Math.max(60, high * 0.45);
    let light = 0,
      left = 0,
      right = 0,
      mismatch = 0,
      expected = 0;
    let leftSamples = 0;
    for (const [luma, rightHalf, shouldBeLit] of probes) {
      if (!rightHalf) leftSamples++;
      if (shouldBeLit) expected++;
      if (luma >= threshold) {
        light++;
        if (rightHalf) right++;
        else left++;
      }
      if (luma >= threshold !== shouldBeLit) mismatch++;
    }
    const round = (value) => Math.round(value * 1000) / 1000;
    return {
      fraction: round(light / probes.length),
      expected: round(expected / probes.length),
      left: round(left / leftSamples),
      right: round(right / (probes.length - leftSamples)),
      mismatch: round(mismatch / probes.length),
    };
  }
  function failures(samples) {
    const first = samples[0];
    const reasons = [];
    if (first.right < 0.91 || first.left > 0.09) reasons.push('quarter_orientation');
    if (samples.some((s) => s.mismatch > 0.095 || Math.abs(s.expected - s.fraction) > 0.065))
      reasons.push('terminator_shape');
    if (samples.length > 1) {
      const last = samples.at(-1);
      if (last.fraction < 0.91 || last.fraction - first.fraction < 0.38)
        reasons.push('full_moon_transition');
      if (samples.some((s, i) => i > 0 && s.fraction + 0.035 < samples[i - 1].fraction)) {
        reasons.push('waxing_sequence');
      }
    }
    return reasons;
  }
  return { measure, failures, progress, times };
};
