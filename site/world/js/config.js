// Settings that change between devices, and the URL switches used for screenshots and testing.
//
//   ?q=low|medium|high   quality (default: a guess from the device)
//   ?t=0.74              the time of day to start at (held in screenshots) (0 midnight, 0.27 dawn, 0.74 golden hour, 0.95 night)
//   ?still=1             no camera drift (for screenshots)
//   ?seed=1717           the city's random seed
//   ?view=x,z,dist,az,el start looking at x, z from dist metres, bearing az, tilt el (radians)
//   ?fps                 show the frame rate

export const QUALITY = {
  // pixelRatio: how sharp; renderScale: the share of those pixels the painting pass renders;
  // samples: multisampling (smooth edges); kuwahara: brush size of the oil-paint filter (0 = off); tileRes: grid points along a 640 m ground
  // tile at its finest (64 -> one every 10 m, 128 -> every 5 m); treeSpacing: metres between forest
  // trees (denser = smaller); treeLevels: how many of the nearest detail levels carry trees;
  // townsfolk: unnamed people in the streets and villages (the engine's own people come on top).
  low:    { pixelRatio: 1.5, renderScale: 1.0,  samples: 4, kuwahara: 0, tileRes: 80, treeSpacing: 24, treeLevels: 1, shadows: true,  shadowSize: 1024, lights: 0, townsfolk: 170, smoke: 40,  glow: 0.9, ao: 0, strokes: 0.7 },
  medium: { pixelRatio: 1.5, renderScale: 1.0,  samples: 4, kuwahara: 2, tileRes: 128, treeSpacing: 17, treeLevels: 2, shadows: true,  shadowSize: 2048, lights: 2, townsfolk: 330, smoke: 70,  glow: 1.0, ao: 0.6, strokes: 1 },
  high:   { pixelRatio: 2,   renderScale: 1.0,  samples: 4, kuwahara: 2, tileRes: 160, treeSpacing: 13, treeLevels: 2, shadows: true,  shadowSize: 4096, lights: 4, townsfolk: 460, smoke: 110, glow: 1.0, ao: 0.7, strokes: 1 },
};

export const params = new URLSearchParams(location.search);

export function chooseQuality() {
  const asked = params.get("q") || safeGet("corva-quality");
  if (asked && QUALITY[asked]) return asked;
  // Phones and small screens start on low; everything else on medium. The toggle changes it.
  const small = Math.min(screen.width, screen.height) < 600;
  const touch = matchMedia("(pointer: coarse)").matches;
  return small || touch ? "low" : "medium";
}

export function safeGet(key) { try { return localStorage.getItem(key); } catch { return null; } }
export function safeSet(key, value) { try { localStorage.setItem(key, value); } catch { /* private mode */ } }

// (how long a day lasts is DAY in world/daily.js: everyone's walking is timed by it)
export const START_TIME = 0.655;       // start in the late afternoon: the streets full, golden hour about to begin
