// What the core feels this frame. SceneHost fills it once per frame, before any part draws.
// Everything is 0 to 1 and eased, so a shader can use it as it is. Read only.

export const signals = {
  /** Seconds since the start. Stands almost still while asleep. */
  time: 0,
  /** Loudness of the voice while speaking, of the microphone while listening. */
  level: 0,
  listening: 0,
  thinking: 0,
  speaking: 0,
  asleep: 0,
  /** 0 is JARVIS, 1 is Ultron. */
  ultron: 0,
  /** 1 is inside the memory. */
  dive: 0,
  /** 1 is aside, making room for the cards. */
  aside: 0,
};

/** Moves `from` to `to` at the same speed on any screen. Bigger is faster. */
export const ease = (from: number, to: number, speed: number, dt: number) =>
  from + (to - from) * (1 - Math.exp(-speed * dt));

/** A part that moves the camera itself while you're in the memory sets `held`. */
export const camera = { held: false };
