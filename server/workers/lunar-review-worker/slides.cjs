'use strict';

module.exports = function makeSlides(english) {
  const size = 328;
  const x = 104,
    y = 151;
  const surface = document.createElement('canvas');
  surface.width = 960;
  surface.height = 640;
  const ctx = surface.getContext('2d', { alpha: false });
  const disk = document.createElement('canvas');
  disk.width = disk.height = size;
  const dc = disk.getContext('2d', { willReadFrequently: true });
  const output = dc.createImageData(size, size);
  const select = (zh, en) => (english ? en : zh);
  const color = { ink: '#eff5fb', secondary: '#acbdcd', accent: '#f2cb83', bg: '#111c2c' };
  const geometry = new Float32Array(size * size * 2);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const nx = (2 * px + 1) / size - 1;
      const ny = (2 * py + 1) / size - 1;
      const i = (py * size + px) * 2;
      geometry[i] = nx;
      geometry[i + 1] = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
    }
  }
  // Use the generated surface's local contrast as texture. Re-lighting removes
  // an incorrect terminator while retaining the source's surface features.
  function texture(pixels) {
    const map = new Float32Array(size * size);
    // A uniform albedo when no model produced a source; no invented lunar terrain.
    if (!pixels) return map;
    for (let i = 0; i < map.length; i++) {
      const j = i * 4;
      const neighbor = 4 * (Math.floor(i / size) * size + Math.max(0, (i % size) - 9));
      map[i] = Math.max(
        -28,
        Math.min(26, (pixels[j] - pixels[neighbor]) * 0.36 + (pixels[j] - 127) * 0.08),
      );
    }
    return map;
  }
  function relight(map, phase) {
    const a = (phase * Math.PI) / 2;
    const horizontal = Math.cos(a),
      forward = Math.sin(a);
    for (let i = 0; i < map.length; i++) {
      const z = geometry[2 * i + 1];
      const incidence = geometry[2 * i] * horizontal + z * forward;
      const bright = Math.max(0, Math.min(1, incidence * 80));
      const base = 32 + bright * (145 + 32 * Math.max(incidence, 0)) + map[i] * (0.12 + bright);
      const j = 4 * i;
      output.data[j] = base + 11 * bright;
      output.data[j + 1] = base + 5;
      output.data[j + 2] = base + 12 - 26 * bright;
      output.data[j + 3] = z > 0 ? 255 : 0;
    }
    dc.putImageData(output, 0, 0);
  }
  function text(value, tx, ty, points, fill, weight = 400, serif = false) {
    ctx.fillStyle = fill;
    ctx.font =
      weight +
      ' ' +
      points +
      'px ' +
      (serif
        ? '"Songti SC", Georgia, serif'
        : 'system-ui, "PingFang SC", "Microsoft YaHei", sans-serif');
    ctx.fillText(value, tx, ty);
  }
  function rule(x1, y1, x2, y2) {
    ctx.strokeStyle = '#38485a';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  function draw(source, map, phase, isVideo, simulated = false) {
    ctx.fillStyle = color.bg;
    ctx.fillRect(0, 0, 960, 640);
    text(
      isVideo
        ? select('从上弦月到满月', 'From first quarter to full Moon')
        : select('认识上弦月', 'The first-quarter Moon'),
      44,
      75,
      44,
      color.ink,
      600,
      true,
    );
    rule(44, 112, 916, 112);
    if (map) relight(map, phase);
    else dc.drawImage(source, 0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(268, 315, 164, 0, 2 * Math.PI);
    ctx.clip();
    ctx.drawImage(disk, x, y);
    ctx.restore();
    const stage =
      phase === 0
        ? select('上弦月', 'First quarter')
        : phase === 1
          ? select('满月', 'Full Moon')
          : select('盈凸月', 'Waxing gibbous');
    text(stage, 525, 247, 38, color.ink, 600, true);
    text(
      select('可见月面的受光比例', 'Illuminated fraction of the lunar disc'),
      526,
      299,
      18,
      color.secondary,
    );
    const fraction = (1 + Math.sin((phase * Math.PI) / 2)) / 2;
    const percent = Math.round(fraction * 100);
    let illumination = percent + '%';
    if (phase > 0 && phase < 1) {
      if (percent === 100) illumination = '>99%';
      else if (percent === 50) illumination = '>50%';
      else illumination = '≈' + percent + '%';
    }
    text(illumination, 522, 380, 65, color.accent, 500);
    text(
      simulated
        ? select(
            isVideo ? '北半球常用示意 · 月相模拟动画' : '北半球常用示意 · 月相科学示意图',
            isVideo
              ? 'Northern Hemisphere · Phase simulation'
              : 'Northern Hemisphere · Scientific diagram',
          )
        : select('北半球常用示意', 'Northern Hemisphere convention'),
      525,
      428,
      18,
      color.secondary,
    );
    rule(44, 512, 916, 512);
    text(
      isVideo
        ? select('从上弦月到满月，约需一周。', 'First quarter to full Moon takes about one week.')
        : select(
            '从地球看，右半圆明亮，左半圆暗。',
            'From Earth, the right half appears illuminated.',
          ),
      44,
      562,
      25,
      color.ink,
      500,
    );
    text(
      isVideo
        ? select(
            '时间已加快。月球公转使我们看到的受光部分逐渐增多。',
            'Time is compressed. As the Moon orbits, more of its sunlit side comes into view.',
          )
        : select(
            '太阳照亮月球的一半。月相取决于我们能看到多少受光面。',
            'Sunlight illuminates half the Moon. Its phase depends on how much of that half we see.',
          ),
      44,
      603,
      18,
      color.secondary,
    );
  }
  return { surface, size, draw, texture, roi: { x, y, size } };
};
