// Natural cubic interpolation preserves surveyed points and joins adjacent spans
// with continuous heading and curvature. Outside the route, extend its end tangent.
export function roadCurve(samples, position, value) {
  const points = samples.map(sample => [position(sample), value(sample)]);
  const knots = points.filter(([x], i) => i === 0 || x > points[i - 1][0] + 1e-6);
  const last = knots.length - 1;
  const curvature = new Float64Array(knots.length);
  const upper = new Float64Array(knots.length);
  const slopes = [];
  const spans = [];

  for (let i = 0; i < last; i++) {
    spans[i] = knots[i + 1][0] - knots[i][0];
    slopes[i] = (knots[i + 1][1] - knots[i][1]) / spans[i];
  }
  for (let i = 1; i < last; i++) {
    const left = spans[i - 1], right = spans[i];
    const pivot = 2 * (left + right) - left * upper[i - 1];
    upper[i] = right / pivot;
    curvature[i] = (6 * (slopes[i] - slopes[i - 1]) - left * curvature[i - 1]) / pivot;
  }
  for (let i = last - 1; i > 0; i--) curvature[i] -= upper[i] * curvature[i + 1];

  const startSlope = slopes[0] - spans[0] * curvature[1] / 6;
  const endSlope = slopes[last - 1] + spans[last - 1] * curvature[last - 1] / 6;
  return x => {
    if (x <= knots[0][0]) return knots[0][1] + (x - knots[0][0]) * startSlope;
    if (x >= knots[last][0]) return knots[last][1] + (x - knots[last][0]) * endSlope;
    let lo = 0, hi = last;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (knots[mid][0] <= x) lo = mid; else hi = mid;
    }
    const h = spans[lo], b = (x - knots[lo][0]) / h, a = 1 - b;
    return a * knots[lo][1] + b * knots[hi][1] + h * h / 6 * (
      (a*a*a - a) * curvature[lo] + (b*b*b - b) * curvature[hi]
    );
  };
}
