// Отдельный поток: ищет людей, пока страница спокойно рисует бой. Обычный, не модульный: так библиотека грузится и в Safari.
let find;
onmessage = async ({ data: { id, img, t } }) => {
  if (!id) {
    try { find = await (await import("./detector.js")).makeDetector(p => postMessage({ p })); postMessage({ ok: true }); }
    catch (e) { postMessage({ fail: String(e) }); }
    return;
  }
  let boxes = null; const t0 = performance.now();
  try { boxes = find(img, t); } catch {}
  img.close?.(); postMessage({ id, boxes, ms: performance.now() - t0 });
};
