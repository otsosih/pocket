// Распознавание людей (MediaPipe). Этот файл грузит и рабочий поток eye-worker.js, и сама страница, если поток не завёлся.
const at = p => new URL(p, import.meta.url).href, VISION = at("./vendor/tasks-vision/"), MODEL = at("./vendor/efficientdet_lite0.tflite");
export async function makeDetector(bar = () => {}) {
  const v = await import(VISION + "vision_bundle.mjs"); bar(0.1);
  const files = await v.FilesetResolver.forVisionTasks(VISION + "wasm"); bar(0.3);
  const r = await fetch(MODEL); if (!r.ok) throw new Error("model " + r.status);
  const buf = new Uint8Array(await r.arrayBuffer()); bar(0.6);
  const d = await v.ObjectDetector.createFromOptions(files, {
    baseOptions: { modelAssetBuffer: buf }, runningMode: "VIDEO", scoreThreshold: 0.42, maxResults: 6, categoryAllowlist: ["person"],
  });
  const find = (img, t) => d.detectForVideo(img, t).detections.map(({ boundingBox: q }) => ({ x: q.originX, y: q.originY, w: q.width, h: q.height }));
  find(new ImageData(320, 320), 1); bar(1);     // первый запуск самый долгий, пусть пройдёт до боя; заодно видно, что всё работает
  return find;
}
