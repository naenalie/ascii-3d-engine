// Small 3x3 matrix helpers. Matrices are row-major arrays of 9 numbers:
// [m00 m01 m02, m10 m11 m12, m20 m21 m22]. A vector is transformed as m * v.

export const identity = () => [1, 0, 0, 0, 1, 0, 0, 0, 1];

export function mul(a, b) {
  const o = new Array(9);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
    }
  }
  return o;
}

// Rotation about the X axis (pitch). y and z turn, x stays.
export function rotX(t) {
  const c = Math.cos(t), s = Math.sin(t);
  return [1, 0, 0, 0, c, -s, 0, s, c];
}

// Rotation about the Y axis (yaw). x and z turn, y stays.
export function rotY(t) {
  const c = Math.cos(t), s = Math.sin(t);
  return [c, 0, s, 0, 1, 0, -s, 0, c];
}

// Rotation about the Z axis (roll).
export function rotZ(t) {
  const c = Math.cos(t), s = Math.sin(t);
  return [c, -s, 0, s, c, 0, 0, 0, 1];
}

// Gram-Schmidt: after many small multiplications a rotation matrix drifts
// and starts to stretch the model. Re-orthonormalising its rows fixes that.
export function orthonormalize(m) {
  let ax = m[0], ay = m[1], az = m[2];
  let l = Math.hypot(ax, ay, az) || 1;
  ax /= l; ay /= l; az /= l;
  let bx = m[3], by = m[4], bz = m[5];
  const d = ax * bx + ay * by + az * bz;
  bx -= d * ax; by -= d * ay; bz -= d * az;
  l = Math.hypot(bx, by, bz) || 1;
  bx /= l; by /= l; bz /= l;
  const cx = ay * bz - az * by, cy = az * bx - ax * bz, cz = ax * by - ay * bx;
  return [ax, ay, az, bx, by, bz, cx, cy, cz];
}

export function det(m) {
  return (
    m[0] * (m[4] * m[8] - m[5] * m[7]) -
    m[1] * (m[3] * m[8] - m[5] * m[6]) +
    m[2] * (m[3] * m[7] - m[4] * m[6])
  );
}

// Apply m to every xyz triple of src, writing into dst (same length).
export function transformAll(m, src, dst) {
  const [a, b, c, d, e, f, g, h, i] = m;
  for (let k = 0; k < src.length; k += 3) {
    const x = src[k], y = src[k + 1], z = src[k + 2];
    dst[k] = a * x + b * y + c * z;
    dst[k + 1] = d * x + e * y + f * z;
    dst[k + 2] = g * x + h * y + i * z;
  }
  return dst;
}

// Direction toward the light from two angles, in camera space
// (x right, y up, z into the screen).
export function lightDir(azimuthDeg, elevationDeg) {
  const az = (azimuthDeg * Math.PI) / 180;
  const el = (elevationDeg * Math.PI) / 180;
  return [Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az)];
}
