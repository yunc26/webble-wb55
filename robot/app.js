'use strict';
const SERVICE = '0000fe40-cc7a-482a-984a-7f2ed5b3e58f';
const DRIVE = '0000fe43-8e22-4541-9d4c-21edae82ed19';
const REFRESH_MS = 100;
// Physical left/right motor groups are opposite to the firmware's channel labels.
const deviceCommand = command => command === 3 ? 4 : command === 4 ? 3 : command;
const names = ['정지', '전진', '후진', '좌회전', '우회전'];
const $ = id => document.getElementById(id);
const buttons = [...document.querySelectorAll('.direction')];
let device, transport, held = null, refresh, lastRefresh = 0;
let connecting = false;
function log(message) {
  const lines = $('log').textContent.split('\n').filter(Boolean);
  lines.push(`${new Date().toLocaleTimeString()}  ${message}`);
  $('log').textContent = lines.slice(-40).join('\n');
}
function showMotion(command) {
  $('motion').textContent = `${names[command]} 명령`;
  buttons.forEach(b => b.classList.toggle('active', Number(b.dataset.command) === command));
}
function showConnection(connected) {
  $('status').textContent = connected ? `${device.name || 'WBA65'} 연결됨` : '연결 안 됨';
  $('status-dot').classList.toggle('connected', connected);
  $('connect').disabled = connected || connecting || !navigator.bluetooth || !window.isSecureContext;
  $('disconnect').disabled = !connected;
  buttons.forEach(b => { b.disabled = !connected; });
}
function stop() {
  const wasHeld = held !== null;
  held = null;
  clearInterval(refresh);
  transport?.send(0);
  showMotion(0);
  if (wasHeld) log('정지 명령');
}
function begin(command, owner) {
  if (!transport || transport.closed || held !== null || document.hidden) return;
  held = { command, owner };
  lastRefresh = performance.now();
  showMotion(command);
  log(`${names[command]} / 듀티 75%`);
  transport.send(deviceCommand(command));
  refresh = setInterval(() => {
    const now = performance.now();
    if (!held || now - lastRefresh > 250 || document.hidden) { stop(); return; }
    lastRefresh = now;
    transport.send(deviceCommand(held.command));
  }, REFRESH_MS);
}
function disconnected() {
  transport?.close();
  transport = null;
  stop();
  showConnection(false);
  $('notice').textContent = '연결이 끊겼습니다. 다시 연결한 뒤 방향 버튼을 누르세요.';
  log('BLE 연결 해제');
}
function failed(error) {
  log(`전송 실패: ${error.message}`);
  device?.gatt?.disconnect();
  disconnected();
  $('notice').textContent = '통신 오류로 조종을 중단했습니다. 다시 연결하세요.';
}
$('connect').addEventListener('click', async () => {
  if (connecting) return;
  connecting = true;
  showConnection(false);
  $('notice').textContent = 'WBA65 장치를 선택하세요.';
  try {
    device = await navigator.bluetooth.requestDevice({ filters: [{ namePrefix: 'WBA65' }], optionalServices: [SERVICE] });
    device.addEventListener('gattserverdisconnected', disconnected);
    const server = await device.gatt.connect();
    const service = await server.getPrimaryService(SERVICE);
    const characteristic = await service.getCharacteristic(DRIVE);
    if (!characteristic.properties.writeWithoutResponse) throw new Error('로봇 제어 특성이 올바르지 않습니다.');
    await characteristic.writeValueWithoutResponse(new Uint8Array([0xA5, 0]));
    if (!device.gatt.connected) throw new Error('연결이 끊겼습니다.');
    transport = new DriveTransport(characteristic, failed);
    showConnection(true);
    $('notice').textContent = '연결 완료. 버튼을 누르면 이동하고, 놓으면 정지합니다.';
    log('로봇 제어 연결 완료 / 초기 정지');
  } catch (error) {
    device?.gatt?.disconnect();
    disconnected();
    $('notice').textContent = `연결 실패: ${error.message} 로봇용 펌웨어가 설치되어 있는지 확인하세요.`;
  } finally { connecting = false; showConnection(Boolean(transport && !transport.closed)); }
});
$('disconnect').addEventListener('click', () => {
  stop();
  device?.gatt?.disconnect();
  disconnected();
});
for (const button of buttons) {
  button.addEventListener('pointerdown', event => {
    if (event.button !== 0 || held !== null || button.disabled) return;
    event.preventDefault();
    button.focus({ preventScroll: true });
    button.setPointerCapture(event.pointerId);
    begin(Number(button.dataset.command), `pointer:${event.pointerId}`);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    button.addEventListener(type, event => { if (held?.owner === `pointer:${event.pointerId}`) stop(); });
  }
  button.addEventListener('contextmenu', event => event.preventDefault());
  button.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.repeat) { event.preventDefault(); begin(Number(button.dataset.command), 'key:Enter'); }
  });
}
const keys = { ArrowUp: 1, ArrowDown: 2, ArrowLeft: 3, ArrowRight: 4 };
window.addEventListener('keydown', event => {
  if (event.key === ' ' || event.key === 'Escape') { event.preventDefault(); stop(); }
  if (keys[event.key] && transport) {
    event.preventDefault();
    if (!event.repeat) begin(keys[event.key], `key:${event.key}`);
  }
});
window.addEventListener('keyup', event => { if (held?.owner === `key:${event.key}`) stop(); });
window.addEventListener('blur', stop);
window.addEventListener('pagehide', () => { stop(); device?.gatt?.disconnect(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
showConnection(false);
if (!navigator.bluetooth || !window.isSecureContext) {
  $('notice').textContent = 'Web Bluetooth를 지원하는 Chrome 또는 Edge에서 localhost 또는 HTTPS로 열어주세요.';
}
