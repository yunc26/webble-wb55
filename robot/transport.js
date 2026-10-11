/* One GATT write at a time; STOP supersedes pending motion. */
class DriveTransport {
  constructor(characteristic, onFailure) {
    this.characteristic = characteristic;
    this.onFailure = onFailure;
    this.pending = null;
    this.busy = false;
    this.closed = false;
    this.stopPending = false;
  }
  send(command) {
    if (this.closed) return;
    if (command === 0) { this.pending = null; this.stopPending = true; }
    else this.pending = command;
    void this.pump();
  }
  close() { this.closed = true; this.pending = null; this.stopPending = false; }
  async pump() {
    if (this.busy || this.closed) return;
    this.busy = true;
    try {
      while (!this.closed && (this.stopPending || this.pending !== null)) {
        const command = this.stopPending ? 0 : this.pending;
        if (this.stopPending) this.stopPending = false;
        else this.pending = null;
        let timer;
        try {
          await Promise.race([
            this.characteristic.writeValueWithoutResponse(new Uint8Array([0xA5, command])),
            new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('BLE 전송 지연')), 250); })
          ]);
        } finally { clearTimeout(timer); }
      }
    } catch (error) {
      if (!this.closed) { this.close(); this.onFailure(error); }
    } finally { this.busy = false; }
  }
}
if (typeof module !== 'undefined') module.exports = DriveTransport;
