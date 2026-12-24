// Куда смотрит камера и где на экране предмет, висящий в реальном пространстве.
// Мир: x на восток, y на север, z вверх. Проверяет aim.test.js.
const rad = Math.PI / 180;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Углы DeviceOrientation → оси экрана в мире. angle: поворот экрана (0, 90, 180, 270).
export function pose(alpha, beta, gamma, angle = 0) {
  const cA = Math.cos(alpha * rad), sA = Math.sin(alpha * rad);
  const cB = Math.cos(beta * rad), sB = Math.sin(beta * rad);
  const cG = Math.cos(gamma * rad), sG = Math.sin(gamma * rad);
  const x = [cA * cG - sA * sB * sG, cG * sA + cA * sB * sG, -cB * sG];
  const y = [-cB * sA, cA * cB, sB];
  const z = [cG * sA * sB + cA * sG, sA * sG - cA * cG * sB, cB * cG];
  const c = Math.cos(angle * rad), s = Math.sin(angle * rad);
  return {
    right: x.map((v, i) => c * v - s * y[i]),
    up: x.map((v, i) => s * v + c * y[i]),
    fwd: z.map(v => -v),                       // основная камера смотрит из спинки телефона
  };
}

// Азимут взгляда. Если телефон лежит экраном вверх, берём направление его верхнего края.
export function yawOf(p) {
  const v = Math.abs(p.fwd[2]) > 0.8 ? p.up : p.fwd;
  return Math.atan2(v[0], v[1]) / rad;
}

export function toScreen(az, el, p, f, W, H) {
  const c = Math.cos(el * rad), d = [Math.sin(az * rad) * c, Math.cos(az * rad) * c, Math.sin(el * rad)];
  const x = dot(d, p.right), y = dot(d, p.up), z = dot(d, p.fwd);
  // Сзади или далеко сбоку: на экране точки нет, есть только сторона, куда повернуться.
  if (z < 0.1) return { front: false, dx: x, dy: -y };
  return { front: true, dx: x, dy: -y, x: W / 2 + f * x / z, y: H / 2 - f * y / z };
}

// Фокус в пикселях экрана: основная камера айфона видит около 68° по длинной стороне кадра.
export function focal(vw, vh, W, H) {
  return Math.max(vw, vh) * Math.max(W / vw, H / vh) / 2 / Math.tan(34 * rad);
}
