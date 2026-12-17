/**
 * Field Sales (Dec 2026): set while the phone is sharing its location in work hours. Android's
 * Back key on Home then sends the app to the background instead of closing it: closing the app
 * also stopped the location service (the salesman's route ended at the time he pressed Back
 * twice).
 */
let active = false;

export function setLocationSharingActive(on: boolean): void {
  active = on;
}

export function isLocationSharingActive(): boolean {
  return active;
}
