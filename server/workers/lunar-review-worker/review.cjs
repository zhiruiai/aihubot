'use strict';

module.exports = async function review(input, meter, lesson) {
  const urls = [];
  function localUrl(blob) {
    const url = URL.createObjectURL(blob);
    urls.push(url);
    return url;
  }
  function bytes(encoded) {
    if (typeof encoded !== 'string' || !encoded.length || encoded.length > 14_000_000)
      throw Error('invalid_media_size');
    return Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  }
  function asBase64(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result.slice(r.result.indexOf(',') + 1));
      r.onerror = () => reject(Error('media_read'));
      r.readAsDataURL(blob);
    });
  }
  function event(element, type) {
    return new Promise((resolve, reject) => {
      const abort = new AbortController();
      const timer = setTimeout(() => done(false), 12000);
      function done(ok) {
        clearTimeout(timer);
        abort.abort();
        if (ok) resolve();
        else reject(Error('media_decode_' + type));
      }
      element.addEventListener(type, () => done(true), { signal: abort.signal });
      element.addEventListener('error', () => done(false), { signal: abort.signal });
    });
  }
  async function seek(video, time) {
    const ready = event(video, 'seeked');
    video.currentTime = time;
    await ready;
  }
  async function frames(blob, output = false) {
    const v = document.createElement('video');
    v.preload = 'auto';
    v.muted = true;
    const ready = event(v, 'loadedmetadata');
    v.src = localUrl(blob);
    await ready;
    if (!Number.isFinite(v.duration)) await seek(v, 1e8);
    const duration = v.duration;
    if (
      !Number.isFinite(duration) ||
      duration < 0.3 ||
      duration > 45 ||
      !v.videoWidth ||
      v.videoWidth * v.videoHeight > 9_000_000
    )
      throw Error('invalid_clip');
    const samples = [];
    for (const fraction of meter.times) {
      await seek(v, Math.min(duration * fraction, duration - 0.04));
      samples.push(region(v, v.videoWidth, v.videoHeight, output));
    }
    v.removeAttribute('src');
    v.load();
    return { samples, duration };
  }
  function region(source, width, height, output = false) {
    if (width * height > 24_000_000) throw Error('invalid_image');
    const extent = (Math.min(width, height) * 2) / 3;
    const roi = output
      ? lesson.roi
      : { x: (width - extent) / 2, y: (height - extent) / 2, size: extent };
    const c = document.createElement('canvas');
    c.width = c.height = lesson.size;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(source, roi.x, roi.y, roi.size, roi.size, 0, 0, c.width, c.height);
    return { canvas: c, pixels: ctx.getImageData(0, 0, c.width, c.height).data };
  }
  const measure = (s, t) => meter.measure(s.pixels, lesson.size, t);
  const encodePng = () =>
    new Promise((resolve, reject) =>
      lesson.surface.toBlob((v) => (v ? resolve(v) : reject(Error('png_encode'))), 'image/png'),
    );
  async function renderImage(source, videoSurface) {
    const simulated = source === null;
    const before = simulated ? undefined : measure(source, 0);
    const reasons = before ? meter.failures([before]) : [];
    for (const relight of simulated || reasons.length ? [true] : [false, true]) {
      const map = relight ? lesson.texture((source ?? videoSurface)?.pixels) : null;
      lesson.draw(source?.canvas, map, 0, false, simulated);
      const blob = await encodePng();
      const decoded = await createImageBitmap(blob);
      const after = measure(region(decoded, decoded.width, decoded.height, true), 0);
      decoded.close();
      if (!meter.failures([after]).length)
        return {
          blob,
          audit: {
            source: simulated ? 'phase-simulation' : 'image-model',
            outcome: reasons.length ? 'repaired' : 'passed',
            reasons,
            ...(before && { before }),
            after,
          },
        };
      reasons.push('encoded_image_recheck');
    }
    throw Error('image_failed_review');
  }
  async function encode(source, relight, simulated) {
    const mime = ['video/mp4;codecs=avc1.42001f', 'video/webm;codecs=vp8'].find((m) =>
      MediaRecorder.isTypeSupported(m),
    );
    if (!mime) throw Error('video_encoder_unavailable');
    const maps = relight ? source.map((s) => lesson.texture(s?.pixels)) : [];
    const paint = (t) => {
      let index = 0;
      for (let i = 1; i < source.length; i++) {
        if (Math.abs(t - meter.times[i]) < Math.abs(t - meter.times[index])) index = i;
      }
      lesson.draw(source[index]?.canvas, maps[index], meter.progress(t), true, simulated);
    };
    paint(0);
    const stream = lesson.surface.captureStream(24);
    const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 2200000 });
    const chunks = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size) chunks.push(e.data);
    };
    const finished = new Promise((resolve, reject) => {
      recorder.onstop = resolve;
      recorder.onerror = () => reject(Error('video_encode'));
    });
    try {
      recorder.start();
      const start = performance.now();
      const duration = 6000;
      for (;;) {
        const t = (performance.now() - start) / duration;
        paint(Math.min(1, t));
        if (t >= 1) break;
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
      await new Promise((resolve) => setTimeout(resolve, 110));
      recorder.stop();
      await finished;
    } finally {
      stream.getTracks().forEach((track) => track.stop());
    }
    const blob = new Blob(chunks, { type: mime.split(';')[0] });
    if (!blob.size || blob.size > 10 * 1024 * 1024) throw Error('invalid_output_size');
    return blob;
  }
  async function renderVideo(samples, simulated) {
    const before = simulated ? undefined : samples.map((s, i) => measure(s, meter.times[i]));
    const reasons = before ? meter.failures(before) : [];
    const mustRelight = simulated || reasons.length > 0;
    for (const relight of mustRelight ? [true] : [false, true]) {
      const blob = await encode(samples, relight, simulated);
      const checked = await frames(blob, true);
      const after = checked.samples.map((s, i) => measure(s, meter.times[i]));
      if (checked.duration >= 5 && checked.duration <= 9 && !meter.failures(after).length) {
        return {
          blob,
          audit: {
            source: simulated ? 'phase-simulation' : 'video-model',
            outcome: reasons.length ? 'repaired' : 'passed',
            reasons,
            sampledFrames: after.length,
            ...(before && { before }),
            after,
            duration: checked.duration,
          },
        };
      }
      reasons.push('encoded_video_recheck');
    }
    throw Error('video_failed_review');
  }
  try {
    // Each explicit null is an independent public-model failure. An absent or
    // corrupt input must fail, and never silently turn into a simulation.
    let imageSource = null;
    if (input.image !== null) {
      const decoded = await createImageBitmap(new Blob([bytes(input.image)]));
      try {
        imageSource = region(decoded, decoded.width, decoded.height);
      } finally {
        decoded.close();
      }
    }
    const simulated = input.video === null;
    const samples = simulated
      ? [imageSource]
      : (await frames(new Blob([bytes(input.video)], { type: 'video/mp4' }))).samples;
    const image = await renderImage(imageSource, samples[0]);
    const video = await renderVideo(samples, simulated);
    return {
      image: await asBase64(image.blob),
      video: await asBase64(video.blob),
      videoMime: video.blob.type,
      report: { image: image.audit, video: video.audit },
    };
  } finally {
    urls.forEach((url) => URL.revokeObjectURL(url));
  }
};
