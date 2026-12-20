// Online payments are disabled during DrivePortz Free Beta.
export function loadCashfreeScript() {
  return Promise.resolve(false);
}
