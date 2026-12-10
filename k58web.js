// K58 Gauge — web version for iPhone (Bluefy) / any browser with Web Bluetooth.
// Implements the same window.AndroidBle bridge that the Android app's Kotlin side provides,
// so index.html runs unchanged. Missing on the web: USB-OTG flashing, background running.
(function () {
  'use strict';
  const SVC = '6e400001-b5a3-f393-e0a9-e50e24dcca9e';
  const RX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e';   // phone writes
  const TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e';   // gauge notifies
  const FWB = '6e400004-b5a3-f393-e0a9-e50e24dcca9e';  // gauge firmware: raw packets (newer firmware only)
  const CHUNK = 100;                                    // write size that fits any iOS MTU (the gauge rejoins lines at \n)
  const enc = new TextEncoder();
  const ls = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { } }
  };
  const K = () => window.K58;
  function emit(type, o) { const e = Object.assign({ type }, o || {}); setTimeout(() => { try { K().onEvent(JSON.stringify(e)); } catch (x) { } }, 0); }
  function state(s, detail) { emit('state', { state: s, detail: detail === undefined ? '' : String(detail) }); }

  // ---------------- BLE ----------------
  const devices = new Map();          // id -> BluetoothDevice
  let fwChar = null;
  let dev = null, rxChar = null, ready = false, wantLink = false, retries = 0, retryTimer = 0;
  let wq = Promise.resolve(), dec = new TextDecoder(), buf = '';
  let live = {}, fastAt = 0, lastFeed = 0, lastSpd = null;

  function bleSupported() { return !!(navigator.bluetooth && navigator.bluetooth.requestDevice); }

  async function pick() {
    const d = await navigator.bluetooth.requestDevice({
      filters: [{ services: [SVC] }, { namePrefix: 'K58' }],
      optionalServices: [SVC]
    });
    devices.set(d.id, d);
    ls.set('k58.web.name.' + d.id, d.name || 'K58');
    return d;
  }

  function onNotify(ev) {
    const v = ev.target.value;
    buf += dec.decode(new Uint8Array(v.buffer, v.byteOffset, v.byteLength), { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1);
      if (!line) continue;
      if (line.startsWith('{"ev":"status"')) { try { const m = JSON.parse(line); live = m.data || {}; Gps.onStatus(live); if (Date.now() - fastAt > 600) Top.onStatus(live); } catch (e) { } }
      else if (line.startsWith('{"ev":"f"')) { try {
        const a = JSON.parse(line).d, now = Date.now(); fastAt = now; Gps.onStatus(live);
        Object.assign(live, { rpm: a[0], tps: a[1], engine: a[2], battery: a[3], injector: a[4], ignition: a[5], gpsSpeedKmh: a[6], gpsFix: !!a[7], afrAdx: a[8] });
        if (a[6] !== lastSpd || now - lastFeed >= 250) { lastSpd = a[6]; lastFeed = now; Top.onStatus(live); }   // one sample per GPS update
      } catch (e) { } }
      try { K().onLine(line); } catch (e) { console.error(e); }
    }
    if (buf.length > 20000) buf = '';
  }

  function onGone() {
    ready = false; rxChar = null; Gps.linked(false);
    if (!wantLink) { state('idle'); return; }
    if (retries >= 30) { wantLink = false; state('error', 'เชื่อมต่อใหม่ไม่สำเร็จ — กดเชื่อมต่ออีกครั้ง'); return; }
    retries++;
    state('reconnecting', 'สัญญาณหลุด กำลังต่อใหม่ (' + retries + ')…');
    clearTimeout(retryTimer); retryTimer = setTimeout(() => link(dev), Math.min(1000 * retries, 5000));
  }

  async function link(d) {
    if (!d) return;
    dev = d; wantLink = true; buf = ''; dec = new TextDecoder();
    state('connecting');
    try {
      d.removeEventListener('gattserverdisconnected', onGone);
      d.addEventListener('gattserverdisconnected', onGone);
      const g = await d.gatt.connect();
      const s = await g.getPrimaryService(SVC);
      const tx = await s.getCharacteristic(TX);
      rxChar = await s.getCharacteristic(RX);
      try { fwChar = await s.getCharacteristic(FWB); } catch (_) { fwChar = null; }
      tx.removeEventListener('characteristicvaluechanged', onNotify);
      tx.addEventListener('characteristicvaluechanged', onNotify);
      await tx.startNotifications();
      ready = true; retries = 0; wq = Promise.resolve();
      state('connected', 185);   // the gauge also caps notifications to the real MTU
      Gps.linked(true);
    } catch (e) {
      ready = false;
      if (wantLink && retries < 30) { onGone(); return; }
      state('error', 'เชื่อมต่อไม่สำเร็จ: ' + (e && e.message || e));
    }
  }

  function writeLine(text) {
    if (!ready || !rxChar) return;
    const bytes = enc.encode(text.endsWith('\n') ? text : text + '\n');
    const c = rxChar;
    if (window.k58OtaBusy && text.charAt(0) === '$') return;   // no phone-GPS lines during a firmware update
    const fast = / fw a=data&/.test(text) && c.writeValueWithoutResponse && !window.k58FwSafe;
    const big = / fw a=data&/.test(text);
    wq = wq.then(async () => {
      const step = big ? 180 : CHUNK;           // iOS MTU 185 -> 182 bytes per packet
      for (let o = 0; o < bytes.length; o += step) {
        const part = bytes.slice(o, o + step);
        for (let tries = 0; ; tries++) {          // a failed packet is retried, never skipped (a gap breaks the whole line)
          try {
            if (fast && tries === 0) await c.writeValueWithoutResponse(part);
            else if (c.writeValueWithResponse) await c.writeValueWithResponse(part); else await c.writeValue(part);
            break;
          } catch (e) {
            if (tries >= 2 || !ready) throw e;
            await new Promise(r => setTimeout(r, 40));
          }
        }
      }
    }).catch(e => { console.warn('write', e); });
  }

  // ---------------- phone GPS → NMEA lines for the gauge ----------------
  const Gps = (function () {
    let enabled = ls.get('k58.web.gps', '1') === '1', watch = null, isLinked = false, authed = false, lastFix = 0, st = '--';
    const p2 = n => String(n).padStart(2, '0');
    function sum(body) { let c = 0; for (let i = 0; i < body.length; i++) c ^= body.charCodeAt(i); return '$' + body + '*' + c.toString(16).toUpperCase().padStart(2, '0'); }
    function ll(v, w, pos, neg) { const a = Math.abs(v), d = Math.floor(a), m = (a - d) * 60; return String(d).padStart(w, '0') + m.toFixed(4).padStart(7, '0') + ',' + (v >= 0 ? pos : neg); }
    function nmea(p) {
      const t = new Date(p.timestamp || Date.now());
      const hms = p2(t.getUTCHours()) + p2(t.getUTCMinutes()) + p2(t.getUTCSeconds()) + '.' + p2(Math.floor(t.getUTCMilliseconds() / 10));
      const date = p2(t.getUTCDate()) + p2(t.getUTCMonth() + 1) + p2(t.getUTCFullYear() % 100);
      const c = p.coords, lat = ll(c.latitude, 2, 'N', 'S'), lon = ll(c.longitude, 3, 'E', 'W');
      const kn = (c.speed != null && c.speed >= 0 ? c.speed * 1.943844 : 0).toFixed(2);
      const crs = c.heading != null && !isNaN(c.heading) ? c.heading.toFixed(1) : '';
      const hdop = c.accuracy ? Math.min(50, Math.max(0.5, c.accuracy / 5)).toFixed(1) : '1.0';
      const alt = c.altitude != null ? c.altitude.toFixed(1) : '';
      return [sum('GPRMC,' + hms + ',A,' + lat + ',' + lon + ',' + kn + ',' + crs + ',' + date + ',,,A'),
              sum('GPGGA,' + hms + ',' + lat + ',' + lon + ',1,04,' + hdop + ',' + alt + ',M,0.0,M,,')];
    }
    function report(s) { st = s; emit('phoneGps', { state: s, enabled }); }
    function sync() {
      const want = enabled && isLinked && authed && navigator.geolocation;
      if (want && watch === null) {
        report('กำลังหาตำแหน่ง…');
        watch = navigator.geolocation.watchPosition(p => {
          lastFix = Date.now();
          if (isLinked && authed) nmea(p).forEach(writeLine);
          report('FIX ±' + Math.round(p.coords.accuracy || 0) + ' ม.' + (p.coords.speed != null ? ' · ' + (p.coords.speed * 3.6).toFixed(0) + ' กม./ชม.' : ''));
        }, e => report(e.code === 1 ? 'ไม่ได้รับอนุญาตใช้ตำแหน่ง (ตั้งค่า > Bluefy > ตำแหน่ง)' : 'หาตำแหน่งไม่ได้: ' + e.message),
        { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
      } else if (!want && watch !== null) {
        navigator.geolocation.clearWatch(watch); watch = null;
        report(enabled ? 'รอเชื่อมต่อเกจ' : 'ปิดอยู่');
      } else if (!want) report(!navigator.geolocation ? 'เบราว์เซอร์นี้ไม่มี GPS' : enabled ? 'รอเชื่อมต่อเกจ' : 'ปิดอยู่');
    }
    return {
      set(on) { enabled = !!on; ls.set('k58.web.gps', on ? '1' : '0'); sync(); },
      linked(on) { isLinked = on; if (!on) authed = false; sync(); },
      onStatus() { if (isLinked && !authed) { authed = true; sync(); } },   // status pushes start only after auth
      get state() { return st; }
    };
  })();

  // ---------------- Top Speed (same rules as TopSpeed.kt) ----------------
  const Top = (function () {
    let top = null, last = -1, dirty = false, savedAt = 0;
    try { top = JSON.parse(ls.get('k58.top', 'null')); } catch (e) { top = null; }
    const hist = () => { try { return JSON.parse(ls.get('k58.top.hist', '[]')) || []; } catch (e) { return []; } };
    const num = v => (v === null || v === undefined || isNaN(v)) ? null : +v;
    function save() { if (!dirty) return; ls.set('k58.top', JSON.stringify(top)); dirty = false; savedAt = Date.now(); }
    return {
      onStatus(s) {
        const spd = num(s.gpsSpeedKmh);
        if (!s.gpsFix || spd === null || spd < 0 || spd > 250) { last = -1; return; }
        const held = last < 0 ? -1 : Math.min(last, spd); last = spd;
        if (held > (top ? top.speed : 0) && held >= 5) {
          top = { speed: held, rpm: num(s.rpm), afr: num(s.afrAdx), tps: num(s.tps), ign: num(s.ignition), temp: num(s.engine), gpsPhone: !!s.gpsPhone, t: Date.now() };
          dirty = true;
        }
        if (dirty && Date.now() - savedAt > 2000) save();
      },
      json() { save(); return JSON.stringify({ top, history: hist() }); },
      clear() { if (top) { const h = hist(); h.unshift(top); ls.set('k58.top.hist', JSON.stringify(h.slice(0, 20))); } top = null; last = -1; ls.set('k58.top', 'null'); },
      clearHistory() { ls.set('k58.top.hist', '[]'); }
    };
  })();
  window.addEventListener('pagehide', () => Top.json());
  setTimeout(() => Gps.set(ls.get('k58.web.gps', '1') === '1'), 0);

  // ---------------- files ----------------
  const files = {};   // slot -> {name, bytes, b64}
  function b64of(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
  function bytesOf(b64) { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
  async function sha256(u8) { const h = await crypto.subtle.digest('SHA-256', u8); return Array.from(new Uint8Array(h)).map(b => b.toString(16).padStart(2, '0')).join(''); }
  function ecuInfo(u8) {   // EcuImage.kt: frames = non-FF 128-byte blocks; proven = K58-T81 ID at 0x260C and 422 frames
    if (u8.length !== 65536) return { valid: false, error: 'ไฟล์ต้องมีขนาด 65,536 ไบต์พอดี (ไฟล์นี้ ' + u8.length + ')' };
    let frames = 0;
    for (let b = 0; b < 512; b++) { for (let i = 0; i < 128; i++) if (u8[b * 128 + i] !== 0xFF) { frames++; break; } }
    const ID = [0x01, 0x02, 0xB9, 0x0D, 0x01];
    let idAt = -1;
    for (let a = 0x2000; a < 0x4000 && idAt < 0; a++) { let hit = true; for (let k = 0; k < 5; k++) if (u8[a + k] !== ID[k]) { hit = false; break; } if (hit) idAt = a; }
    const proven = frames === 422 && ID.every((v, k) => u8[0x260C + k] === v);
    return { frames, proven, k58IdAt: idAt, valid: frames >= 300 && frames <= 512 };
  }
  async function setFile(slot, name, u8) {
    files[slot] = { name, bytes: u8, b64: b64of(u8) };
    const j = { slot, name, size: u8.length, sha256: await sha256(u8) };
    if (slot === 'esp') {
      const off = u8.length > 0x10000 && u8[0] === 0xE9 ? 0x10000 : (u8.length > 0x11000 && u8[0x1000] === 0xE9 && u8[0] === 0xFF ? 0 : -1);
      j.offset = off; j.kind = off === 0x10000 ? 'app' : off === 0 ? 'merged' : 'unknown';
    } else Object.assign(j, ecuInfo(u8));
    emit('file', j);
  }
  function download(name, blob) {
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (!ios) {
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
      return;
    }
    saveSheet(name, blob);
  }
  // SAVE_PHONE: iPhone browsers (Bluefy, Safari) ignore <a download>; offer the system share sheet ("Save to Files").
  function saveSheet(name, blob) {
    const old = document.getElementById('k58Save'); if (old) old.remove();
    const file = new File([blob], name, { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const w = document.createElement('div'); w.id = 'k58Save';
    w.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.6);display:flex;align-items:flex-end;justify-content:center';
    w.innerHTML = '<div style="background:#16213a;color:#e8eefc;border:1px solid #31425f;border-radius:16px 16px 0 0;padding:18px 16px 26px;width:100%;max-width:520px;font:15px system-ui">'
      + '<div style="font-weight:700;font-size:17px;margin-bottom:4px">บันทึกลงโทรศัพท์</div>'
      + '<div style="color:#9fb0cc;margin-bottom:14px;word-break:break-all">' + name.replace(/[<>&]/g, '') + ' · ' + blob.size.toLocaleString() + ' ไบต์</div>'
      + '<button id="k58SaveShare" style="width:100%;padding:14px;border:0;border-radius:12px;background:#2ec8b0;color:#05221d;font-weight:700;font-size:16px;margin-bottom:10px">บันทึกลงแอปไฟล์ (Files)</button>'
      + '<a id="k58SaveOpen" href="' + url + '" download="' + name.replace(/"/g, '') + '" target="_blank" style="display:block;text-align:center;padding:13px;border:1px solid #31425f;border-radius:12px;color:#e8eefc;text-decoration:none;margin-bottom:10px">เปิด / ดาวน์โหลดแบบเบราว์เซอร์</a>'
      + '<div id="k58SaveMsg" style="color:#9fb0cc;font-size:13px;margin-bottom:10px">กด "บันทึกลงแอปไฟล์" แล้วเลือก "บันทึกไปยังแอปไฟล์" (Save to Files) → เลือกโฟลเดอร์ → บันทึก</div>'
      + '<button id="k58SaveClose" style="width:100%;padding:12px;border:0;border-radius:12px;background:#24324f;color:#e8eefc">ปิด</button></div>';
    document.body.appendChild(w);
    const msg = t => { document.getElementById('k58SaveMsg').textContent = t; };
    const close = () => { w.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000); };
    document.getElementById('k58SaveClose').onclick = close;
    w.onclick = e => { if (e.target === w) close(); };
    document.getElementById('k58SaveShare').onclick = () => {
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: name })
          .then(() => { msg('บันทึกแล้ว: ' + name); setTimeout(close, 1200); })
          .catch(e => { if (!/abort|cancel/i.test(String(e && e.name) + e)) msg('แชร์ไม่สำเร็จ: ' + (e && e.message || e) + ' — ลองปุ่ม "เปิด / ดาวน์โหลด"'); });
      } else msg('เบราว์เซอร์นี้ไม่มีเมนูแชร์ไฟล์ — กด "เปิด / ดาวน์โหลดแบบเบราว์เซอร์" แทน (ใน Safari จะมีปุ่มดาวน์โหลด)');
    };
  }
  const NO_USB = 'iPhone / เว็บ ใช้สาย USB-OTG ไม่ได้ — ใช้แอป Android หรือแฟลชผ่านเกจ (②)';

  // ---------------- the bridge ----------------
  window.AndroidBle = {
    scan() {
      if (!bleSupported()) { emit('error', { msg: 'เบราว์เซอร์นี้ไม่มีบลูทูธ — บน iPhone ให้เปิดด้วยแอป Bluefy' }); emit('scanStop'); return; }
      pick().then(d => { emit('scan', { name: d.name || 'K58', address: d.id, rssi: '--' }); emit('scanStop'); link(d); })
        .catch(e => { if (!/cancel/i.test(String(e && e.name) + e)) emit('error', { msg: String(e && e.message || e) }); emit('scanStop'); });
    },
    stopScan() { },
    connect(id) {
      const d = devices.get(id);
      if (d) { retries = 0; link(d); return; }
      // after a page reload the browser forgets the device until the user picks it again
      if (navigator.bluetooth && navigator.bluetooth.getDevices) {
        navigator.bluetooth.getDevices().then(list => {
          const g = list.find(x => x.id === id);
          if (g) { devices.set(g.id, g); link(g); } else state('idle');
        }).catch(() => state('idle'));
      } else {   // Bluefy: ask the user to pick it again (works when this came from a button press)
        pick().then(d => { retries = 0; ls.set('k58.last', d.id); link(d); }).catch(() => state('idle'));
      }
    },
    disconnect() { wantLink = false; clearTimeout(retryTimer); try { dev && dev.gatt.connected && dev.gatt.disconnect(); } catch (e) { } ready = false; state('idle'); },
    send(line) { writeLine(line); },
    fwRawOk() { return !!(ready && fwChar && fwChar.writeValueWithoutResponse); },
    fwRawPar(pkt) { return fwChar.writeValueWithoutResponse(pkt); },   // not queued: several per connection event
    fwRaw(pkt) {   // one raw firmware packet, in order with the text lines
      const p = wq.then(() => fwChar.writeValueWithoutResponse(pkt));
      wq = p.catch(() => { });
      return p;
    },
    setPin() { },
    setPhoneGps(on) { Gps.set(on); },
    // files
    pickFile(slot) {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.bin,application/octet-stream';
      inp.onchange = () => { const f = inp.files && inp.files[0]; if (!f) return;
        f.arrayBuffer().then(b => setFile(slot, f.name, new Uint8Array(b))); };
      inp.click();
    },
    fileBase64(slot) { return files[slot] ? files[slot].b64 : ''; },
    setFileB64(slot, name, b64) { setFile(slot, name, bytesOf(b64)); },
    saveFile(name, text) { download(name, new Blob(['﻿' + text], { type: 'text/plain;charset=utf-8' })); return 'ดาวน์โหลด: ' + name; },
    saveBinary(name, b64) { download(name, new Blob([bytesOf(b64)], { type: 'application/octet-stream' })); return 'ดาวน์โหลด: ' + name; },
    shareImage(name, b64, save) {
      const blob = new Blob([bytesOf(b64)], { type: 'image/png' });
      const file = window.File ? new File([blob], name, { type: 'image/png' }) : null;
      if (!save && file && navigator.canShare && navigator.canShare({ files: [file] })) navigator.share({ files: [file], title: 'K58 Top Speed' }).catch(() => { });
      else download(name, blob);
    },
    // USB flashing: not possible from a browser on iPhone
    usbList() { return JSON.stringify({ devices: [] }); },
    flashEsp() { return NO_USB; }, ecuFlash() { return NO_USB; }, ecuInfo() { return NO_USB; },
    flashStop() { }, flashBusy() { return false; },
    // top speed
    topGet() { return Top.json(); }, topClear() { Top.clear(); }, topClearHistory() { Top.clearHistory(); },
    // misc
    setLandscape(on) {
      try { if (on && screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => { }); else if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (e) { }
      document.documentElement.classList.toggle('wantLand', !!on);
    },
    openUrl(u) { window.open(u, '_blank'); },
    openWifiSettings() { alert('เปิด ตั้งค่า → Wi-Fi แล้วเลือก K58_GAUGE_OTA'); },
    toast() { }
  };
  window.K58_WEB = true;
})();
