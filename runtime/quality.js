// Hysteresis in display time. Frame pacing alone is used only on devices
// without GPU timings. Fixed-size benchmarks never use adaptive sampling.
const levels = [1, .84, .7, .58, .48];
export function qualityControl(budget) {
  const target = Math.max(8, budget);
  let level = 0, slow = 0, fast = 0, idle = 0, settling = 0;
  return {
    get scale() { return levels[level]; },
    update(interval, gpu, drawn) {
      if (interval <= 0 || interval > 1000) return false;
      interval = Math.min(100, interval);
      if (!drawn) {
        idle += interval;
        if (!level || idle < 450) return false;
        level = 0;
      } else {
        idle = 0;
        if (settling > 0) { settling -= interval; return false; }
        // Leave headroom for the compositor and the occasional expensive frame.
        const over = gpu > 0 ? gpu > target * .84 : interval > target * 1.35;
        const spare = interval < target * 1.15 && (!gpu || gpu < target * .54);
        slow = Math.max(0, slow + (over ? interval : -interval * 1.5));
        fast = spare ? fast + interval : 0;
        if (slow >= 300 && level < levels.length - 1) level++;
        else if (fast >= 2500 && level > 0) level--;
        else return false;
      }
      slow = fast = idle = 0; settling = 400;
      return true;
    },
  };
}
