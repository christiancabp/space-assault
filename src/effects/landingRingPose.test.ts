import { describe, expect, it } from 'vitest';
import { landingRingPose, ringLightIntensity } from './landingRingPose';

describe('landingRingPose', () => {
  const PLANE = 0;
  const LAUNCH = -30;

  it('keeps the ring on the plane wherever the object is', () => {
    for (const z of [-30, -17.5, -4, -0.1]) {
      expect(z + landingRingPose(z, LAUNCH, PLANE).offsetZ).toBeCloseTo(PLANE);
    }
  });

  it('starts faint and wide, and firms up as the object closes in', () => {
    const far = landingRingPose(-30, LAUNCH, PLANE);
    const mid = landingRingPose(-15, LAUNCH, PLANE);
    const near = landingRingPose(-0.01, LAUNCH, PLANE);
    expect(far.opacity).toBeCloseTo(0.25);
    expect(far.scale).toBeCloseTo(1.5);
    expect(mid.opacity).toBeGreaterThan(far.opacity);
    expect(mid.scale).toBeLessThan(far.scale);
    expect(near.opacity).toBeGreaterThan(0.84);
    expect(near.scale).toBeLessThan(1.01);
  });

  it('hides once the object has reached or passed the plane', () => {
    expect(landingRingPose(-0.5, LAUNCH, PLANE).visible).toBe(true);
    expect(landingRingPose(0, LAUNCH, PLANE).visible).toBe(false);
    expect(landingRingPose(3, LAUNCH, PLANE).visible).toBe(false);
  });

  it('stays in range for an object launched very close to the plane', () => {
    const pose = landingRingPose(-0.2, -0.3, PLANE);
    expect(pose.opacity).toBeGreaterThanOrEqual(0.25);
    expect(pose.opacity).toBeLessThanOrEqual(0.85);
    expect(pose.scale).toBeGreaterThanOrEqual(1);
    expect(pose.scale).toBeLessThanOrEqual(1.5);
  });

  it('works for a plane that is not at zero', () => {
    const pose = landingRingPose(-10, -40, 5);
    expect(-10 + pose.offsetZ).toBeCloseTo(5);
    expect(pose.visible).toBe(true);
  });
});

describe('ringLightIntensity', () => {
  const RANGE = 26;
  const MAX = 9;

  it('is dark while the object is far away, and once it has passed', () => {
    expect(ringLightIntensity(RANGE, RANGE, MAX)).toBe(0);
    expect(ringLightIntensity(40, RANGE, MAX)).toBe(0);
    expect(ringLightIntensity(0, RANGE, MAX)).toBe(0);
    expect(ringLightIntensity(-2, RANGE, MAX)).toBe(0);
  });

  it('rises steadily as the object closes in, up to the maximum', () => {
    let last = 0;
    for (let remaining = RANGE - 1; remaining > 0; remaining -= 1) {
      const now = ringLightIntensity(remaining, RANGE, MAX);
      expect(now).toBeGreaterThan(last);
      expect(now).toBeLessThanOrEqual(MAX);
      last = now;
    }
    expect(ringLightIntensity(0.01, RANGE, MAX)).toBeCloseTo(MAX, 1);
  });

  it('stays subtle until late: under a quarter strength at half distance', () => {
    expect(ringLightIntensity(RANGE / 2, RANGE, MAX)).toBeCloseTo(MAX / 4);
  });

  it('is zero for a nonsense range', () => {
    expect(ringLightIntensity(5, 0, MAX)).toBe(0);
  });
});
