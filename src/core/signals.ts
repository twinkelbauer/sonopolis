/**
 * THE CONTRACT between data, audio and visuals.
 * Every signal is a number normalized to 0..1.
 * Adding a signal = add one line here (announce it in the team chat).
 */
export const SIGNALS = {
  traffic: 'Vehicle counts across the city (0 = empty streets, 1 = rush hour)',
  waterLevel: 'Elbe water level / tide (0 = low tide, 1 = high tide)',
  airQuality: 'Air pollution index (0 = clean, 1 = bad)',
  bikes: 'Bike counter activity (0 = none, 1 = busy)',
} as const

export type SignalName = keyof typeof SIGNALS
export const SIGNAL_NAMES = Object.keys(SIGNALS) as SignalName[]
