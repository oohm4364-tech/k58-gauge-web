// K58 DEMO: a pretend gauge behind a fake Web Bluetooth device, so the real app UI can be tried
// without a gauge. It answers the same line protocol as the firmware (K58_BLE_LINK.h): one JSON
// reply per line, streams as {"part"} lines, status / fast-frame pushes, screen bands for the mirror.
(function () {
  'use strict';
  const enc = new TextEncoder(), dec = new TextDecoder();
  function chr() { const l = {}; return { l, addEventListener(t, f) { (l[t] = l[t] || []).push(f); }, removeEventListener(t, f) { l[t] = (l[t] || []).filter(x => x !== f); }, startNotifications() { return Promise.resolve(); } }; }
  const tx = chr(), rx = chr();
  let inbuf = '', q = [], pumping = false;
  function notifyLine(s) { const b = enc.encode(s + '\n'); for (let i = 0; i < b.length; i += 180) q.push(b.slice(i, i + 180)); pump(); }
  function pump() {
    if (pumping) return; pumping = true;
    const step = () => {
      const n = Math.min(q.length, 6);
      for (let k = 0; k < n; k++) { const p = q.shift(); const ev = { target: { value: new DataView(p.buffer, p.byteOffset, p.length) } }; (tx.l.characteristicvaluechanged || []).forEach(f => f(ev)); }
      if (q.length) setTimeout(step, 8); else pumping = false;
    };
    setTimeout(step, 8);
  }
  const reply = (id, o) => notifyLine(JSON.stringify(Object.assign({ id: +id }, o)));
  const ok = (id, msg) => reply(id, { ok: true, msg: msg || 'OK' });
  const fail = (id, code, msg) => reply(id, { ok: false, code, msg });
  const data = (id, d) => reply(id, { ok: true, data: d });
  function stream(id, parts, file, gapMs) { let i = 0; const go = () => { if (i < parts.length) { notifyLine(JSON.stringify({ id: +id, part: parts[i++] })); setTimeout(go, gapMs || 4); } else notifyLine(JSON.stringify({ id: +id, ok: true, end: true, file })); }; go(); }

  // ---------------- simulated bike ----------------
  const S = {
    t: 0, rpm: 1500, spd: 0, tps: 0, afr: 14.2, temp: 62, ign: 12, inj: 2.1, bat: 13.8, seq: 0,
    ecm: true, gpsFix: true, sats: 11, lat: 13.7563, lon: 100.5018, drags: 3, laps: 5, glog: false, trackPts: 312,
    page: 0, wifi: false, lang: 'th', accent: '#20C9EB', mode: 'auto', theme: 'night', gpsSource: 0, pinOk: false,
    dtcStatus: 'ยังไม่ได้อ่าน', dtcPage: 1, dtcDone: 0, scan: false,
    slots: [1, 0, 2, 6, 7, 5, 5, 4, 1, 2, 6, 3, 5, 0, 1, 2, 3, 4, 5, 6, 7, 9, 8, 11, 12],
    tpsDeg: false, gpsHz: 10, t20Off: false, mapRec: false, numAuto: true, numColor: '#FFFFFF', brightness: 2,
    axAuto: true, flash: null, bin: null, binGot: null, armed: false
  };
  const RPM_AX = [1099, 1236, 1374, 1511, 1648, 1786, 1923, 2060, 2335, 2610, 2885, 3160, 3435, 3710, 3985, 4260, 4535, 4810, 5085, 5360, 5910, 6460, 7010, 8110, 9210, 10310, 11410, 12510, 13610];
  const TPS_AX = [0, 0.4, 0.8, 1.3, 1.7, 2.1, 2.9, 4.2, 6.2, 8.3, 10.4, 13, 15.4, 18.3, 23.3, 28.3, 33.2, 39.4, 45.8, 51.9, 58, 64.2, 74, 89.9, 99.6];
  const ADX_R = [800, 1000, 1100, 1200, 1300, 1400, 1500, 1600, 1800, 2000, 2250, 2500, 2750, 3000, 3250, 3500, 3700, 4000, 4250, 4500, 5000, 5500, 6000, 7000, 8000, 9000, 10000, 11000, 12000];
  const ADX_T = [0, 0.4, 0.8, 1.2, 1.4, 1.7, 2.3, 3.4, 5, 6.7, 8.4, 10.5, 12.4, 14.8, 18.8, 22.8, 26.8, 31.8, 36.9, 41.9, 46.8, 51.8, 59.7, 72.5, 72.5];
  // a ride: idle, pull away, cruise, a full-throttle run, brake, repeat (~60 s)
  function ride() {
    S.t++;
    const T = (S.t / 13) % 60;
    let thr;
    if (T < 6) thr = 0; else if (T < 14) thr = 35 + 20 * Math.sin(T); else if (T < 26) thr = 18 + 4 * Math.sin(T * 1.3);
    else if (T < 38) thr = 96; else if (T < 44) thr = 0; else thr = 25 + 10 * Math.sin(T * 0.7);
    S.tps += (thr - S.tps) * 0.25;
    const target = 1500 + S.tps * 105 + S.spd * 22;
    S.rpm += (Math.min(11800, target) - S.rpm) * 0.18 + (Math.random() - 0.5) * 60;
    const acc = S.tps > 3 ? S.tps * 0.012 - S.spd * 0.0009 : -0.35;
    S.spd = Math.max(0, Math.min(128, S.spd + acc * 1.6));
    S.afr = 14.6 - S.tps * 0.022 + (Math.random() - 0.5) * 0.25;
    S.ign = 10 + S.rpm / 450 - S.tps * 0.05;
    S.inj = 1.6 + S.tps * 0.035 + S.rpm / 9000;
    S.temp = Math.min(92, S.temp + 0.01);
    S.bat = 13.7 + (Math.random() - 0.5) * 0.06;
    S.seq++;
    if (S.flash && S.flash.job === 1) {
      S.flash.sends = Math.min(422, S.flash.sends + 0.35);
      S.flash.elapsedMs += 77;
      if (S.flash.sends >= 422) { S.flash.job = 2; S.flash.phase = 'DONE'; S.flash.step = 'VERIFY'; S.flash.lastVerdict = 'WRITE OK · ตัวนับขึ้น 1'; S.flash.lastAfter = '01018687'; }
    }
  }
  const n = (x, d) => (x === null || x === undefined || isNaN(x)) ? null : +(+x).toFixed(d);
  function status() {
    const now = new Date(), th = new Date(now.getTime() + 7 * 3600e3);
    const p2 = v => String(v).padStart(2, '0');
    return {
      ecm: S.ecm, ecuId: '0102B90D01', ecuIdStatus: 'VERIFIED', touchReady: true, touchCalActive: false, touchStep: 0,
      t17Frames: S.seq, t20Frames: Math.floor(S.seq / 4), t17AgeMs: 40, rpm: n(S.rpm, 0), tps: n(S.tps, 1), engine: n(S.temp, 0),
      battery: n(S.bat, 2), injector: n(S.inj, 2), ignition: n(S.ign, 1), displayMode: S.mode, activeTheme: S.theme,
      gpsFix: S.gpsFix, gpsSat: S.sats, gpsSatView: 18, gpsSatGsa: S.sats, gsaRaw: 'GNGSA,A,3,04,09,16,26,27|', gsv: 'GP 7 / GL 4',
      gpsSpeedKmh: n(S.spd, 1), gpsPhone: S.gpsSource === 2, gpsSource: S.gpsSource, gpsChars: S.seq * 70,
      gpsTimeTH: p2(th.getUTCDate()) + '/' + p2(th.getUTCMonth() + 1) + '/' + (th.getUTCFullYear() + 543) + ' ' + p2(th.getUTCHours()) + ':' + p2(th.getUTCMinutes()) + ':' + p2(th.getUTCSeconds()),
      o2Adx: n(0.45 + (14.7 - S.afr) * 0.1, 2), afrAdx: n(S.afr, 2), afrPlausible: true, t20AgeMs: 120,
      dtcStatus: S.dtcStatus, dtcPage: S.dtcPage, dtcScanActive: S.scan, dtcScanDone: S.dtcDone, dtcClearExperimental: true, ecuTable: '11', tpsAngle: n(S.tps * 0.805, 1), tpsDeg: S.tpsDeg, ecuSpeed: n(S.spd, 0), ecuRaw: (()=>{const r=Math.round(S.rpm);return [r>>8,r&255,Math.round(S.tps*1.5+30),Math.round(S.tps*1.5),160,S.temp+40,150,72,120,98,0,0,Math.round(S.bat*10),Math.round(S.spd),0,Math.round(S.inj*250)&255,Math.round((S.ign+64)*2)].map(x=>(x&255).toString(16).padStart(2,'0').toUpperCase()).join(' ')})(), dtcClearResult: S.clr || 'NOT ATTEMPTED',
      dtc74: S.clr && S.clr.indexOf('ACK') >= 0 ? '00 00 00 00 00 00 00' : '00 08 01 00 00 00 00', dtc73: S.clr && S.clr.indexOf('ACK') >= 0 ? '00 00 00 00 00 00 00' : '00 08 01 0C 01 00 00', t20raw: '12 34 56', liveBusy: !!(S.flash && S.flash.job === 1), liveFresh: true, t17Seq: S.seq, tpsAdx: n(S.tps * 0.75, 2)
    };
  }
  function settings() {
    return {
      t17: 75, t20: 300, screen: 80, sensor: 33, bright: S.brightness, rotate: 1, o2factor: 0.0195, trimfactor: 0.0078, afrbase: 20, afrslope: -0.17857,
      displayMode: S.mode, accent: S.accent, lcdInvert: 1, lcdSwap: 1, lcdDay: 100, lcdNight: 40, lang: S.lang, thaiAvailable: true,
      profile: 0, delay: 3, dist: 402, circuit: 0, goal: 90, drags: S.drags, laps: S.laps, trackPts: S.trackPts, trackRec: S.glog,
      wifi: S.wifi, ssid: 'K58_GAUGE_OTA', gpsSource: S.gpsSource, dtcClearAllowed: true
    };
  }
  const PAGES = ['หน้าหลัก', 'ขับขี่ RIDE', 'ข้อมูล DATA', 'GPS', 'เมนู', 'แผนที่ AFR', 'AFR สด', 'ประวัติ', 'ไฟจุดระเบิด', 'ทริป', 'DTC',
    'ตั้งค่า WiFi', 'ค่าที่เปลี่ยน', 'ธีม/สี', 'หน้าจอ', 'ECM', 'ตั้งค่า GPS', 'Wi-Fi', 'ระบบ', 'จับเวลาเร่ง', 'จับเวลารอบ', 'ภาษา', 'ประวัติแข่ง', 'GPS Logger', 'ตั้งค่าแข่ง', 'ดาวเทียม'];

  // ---------------- gauge screen for the mirror (drawn, then sent like the firmware) ----------------
  const cv = document.createElement('canvas'); cv.width = 320; cv.height = 240; const g = cv.getContext('2d');
  function drawGauge() {
    g.fillStyle = '#05080d'; g.fillRect(0, 0, 320, 240);
    g.fillStyle = '#0d1a2b'; g.fillRect(0, 0, 320, 26);
    g.fillStyle = S.accent; g.font = 'bold 14px sans-serif'; g.fillText(PAGES[S.page] || ('หน้า ' + S.page), 8, 18);
    g.fillStyle = '#7ee2a8'; g.font = '12px sans-serif'; g.fillText('GPS ' + S.sats, 270, 18);
    if (S.page === 4) {
      const tiles = ['RIDE', 'DATA', 'GPS', 'AFR MAP', 'DTC', 'ธีม', 'แข่ง', 'ระบบ'];
      tiles.forEach((t, i) => { const x = 10 + (i % 4) * 76, y = 40 + Math.floor(i / 4) * 90; g.strokeStyle = S.accent; g.lineWidth = 2; g.strokeRect(x, y, 68, 78); g.fillStyle = '#e6edf7'; g.font = 'bold 13px sans-serif'; g.fillText(t, x + 8, y + 44); });
      return;
    }
    g.strokeStyle = '#1a2335'; g.lineWidth = 14; g.beginPath(); g.arc(100, 140, 78, Math.PI * 0.75, Math.PI * 2.25); g.stroke();
    g.strokeStyle = S.accent; g.beginPath(); g.arc(100, 140, 78, Math.PI * 0.75, Math.PI * (0.75 + 1.5 * Math.min(1, S.rpm / 12000))); g.stroke();
    g.fillStyle = '#ffffff'; g.font = 'bold 30px sans-serif'; g.textAlign = 'center'; g.fillText(Math.round(S.rpm), 100, 148); g.font = '11px sans-serif'; g.fillStyle = '#9aa6b8'; g.fillText('RPM', 100, 166);
    g.textAlign = 'left'; g.fillStyle = '#ffffff'; g.font = 'bold 44px sans-serif'; g.fillText(Math.round(S.spd), 200, 100); g.font = '11px sans-serif'; g.fillStyle = '#9aa6b8'; g.fillText('km/h', 200, 116);
    const box = (x, y, l, v, c) => { g.fillStyle = '#111827'; g.fillRect(x, y, 56, 40); g.fillStyle = '#9aa6b8'; g.font = '10px sans-serif'; g.fillText(l, x + 5, y + 13); g.fillStyle = c; g.font = 'bold 16px sans-serif'; g.fillText(v, x + 5, y + 33); };
    box(196, 130, 'AFR', S.afr.toFixed(1), '#fbbf24'); box(258, 130, 'TPS', S.tps.toFixed(0), '#ffffff');
    box(196, 176, 'TEMP', S.temp.toFixed(0), '#ffffff'); box(258, 176, 'BAT', S.bat.toFixed(1), '#7ee2a8');
    g.fillStyle = '#5b6880'; g.font = '10px sans-serif'; g.fillText('ปัดซ้าย/ขวา = เปลี่ยนหน้า · แตะ = เมนู', 8, 234);
  }
  function rgb565(r, gg, b) { return ((r >> 3) << 11) | ((gg >> 2) << 5) | (b >> 3); }
  function encodeRows(y0, rows, scale, wide) {
    const img = g.getImageData(0, 0, 320, 240).data, out = [], cols = 320 / scale;
    for (let y = y0; y < y0 + rows * scale; y += scale) {
      const line = [];
      for (let x = 0; x < cols; x++) { const o = (y * 320 + x * scale) * 4; line.push(wide ? rgb565(img[o], img[o + 1], img[o + 2]) : ((img[o] >> 5) << 5) | ((img[o + 1] >> 5) << 2) | (img[o + 2] >> 6)); }
      const row = y / scale; out.push(row & 255, row >> 8, wide ? 3 : 1);
      for (let x = 0; x < cols;) { let k = 1; while (x + k < cols && k < 255 && line[x + k] === line[x]) k++; out.push(k); if (wide) out.push(line[x] >> 8, line[x] & 255); else out.push(line[x]); x += k; }
    }
    return out;
  }
  const b64 = arr => { let s = ''; for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i]); return btoa(s); };
  function sendBytes(id, bytes, file) { const parts = []; for (let i = 0; i < bytes.length; i += 192) parts.push(b64(bytes.slice(i, i + 192))); stream(id, parts, file, 2); }
  let touchX = null;

  // ---------------- a 64 KB K58-T81-like BIN (axes + tables), made up for the demo ----------------
  function makeBin() {
    const b = new Uint8Array(65536).fill(0xFF), dv = new DataView(b.buffer);
    '03S301 '.split('').forEach((c, i) => { b[2 + i] = c.charCodeAt(0); });
    RPM_AX.forEach((r, i) => dv.setUint16(0x10 + 2 * i, Math.round(r * 3.64086), true));
    TPS_AX.forEach((t, i) => dv.setUint16(0x4A + 2 * i, Math.round(t / 0.0976), true));
    for (let r = 0; r < 29; r++) for (let c = 0; c < 25; c++) {
      const fuel = 600 + c * 210 + r * 35 + (c > 3 ? 0 : 2900);
      dv.setUint16(0x7C + 2 * (r * 25 + c), fuel, true); dv.setUint16(0x626 + 2 * (r * 25 + c), fuel, true);
      b[0xBD0 + r * 25 + c] = Math.round((20 + r * 0.9 - c * 0.3 + 15.72) / 0.3572); b[0xEA5 + r * 25 + c] = b[0xBD0 + r * 25 + c];
      b[0x117A + r * 25 + c] = 0x80;
    }
    [1, 2, 0xB9, 0x0D, 1].forEach((v, i) => { b[0x260C + i] = v; });
    return b;
  }
  S.bin = makeBin();
  function sha8(b) { let h = 2166136261; for (let i = 0; i < b.length; i += 7) { h ^= b[i]; h = Math.imul(h, 16777619) >>> 0; } return h.toString(16).padStart(8, '0') + '0'.repeat(56); }
  function binInfo() { let nonFF = 0; for (let k = 0; k < 512; k++) { for (let i = 0; i < 128; i++) if (S.bin[k * 128 + i] !== 0xFF) { nonFF++; break; } } return { fs: true, have: true, sha256: sha8(S.bin), blocks: nonFF, proven: true, free: 98304, flashOpen: true }; }

  // ---------------- command handler ----------------
  let subMs = 0, fastMs = 0, subT = null, fastT = null;
  function setSub(ms, fast) {
    clearInterval(subT); clearInterval(fastT);
    subMs = ms; if (fast !== undefined) fastMs = fast;
    if (subMs) subT = setInterval(() => notifyLine(JSON.stringify({ ev: 'status', data: status() })), subMs);
    if (fastMs) fastT = setInterval(() => notifyLine(JSON.stringify({ ev: 'f', d: [n(S.rpm, 0), n(S.tps, 1), n(S.temp, 0), n(S.bat, 2), n(S.inj, 2), n(S.ign, 1), n(S.spd, 1), 1, n(S.afr, 2), S.seq, n(S.tps * 0.75, 2)] })), Math.max(60, fastMs));
  }
  function handle(line) {
    if (line[0] === '$') return;   // phone GPS sentences
    const sp = line.indexOf(' '), sp2 = line.indexOf(' ', sp + 1);
    const id = line.slice(0, sp), cmd = sp2 < 0 ? line.slice(sp + 1) : line.slice(sp + 1, sp2);
    const a = Object.fromEntries(new URLSearchParams(sp2 < 0 ? '' : line.slice(sp2 + 1)));
    switch (cmd) {
      case 'hello': return data(id, { fw: 'K58 V11 BLE (จำลอง)', auth: false });
      case 'auth': if (a.pin === '1234') { S.pinOk = true; return ok(id, 'PIN OK'); } return fail(id, 401, 'PIN ไม่ถูกต้อง (โหมดจำลองใช้ 1234)');
      case 'ping': return ok(id, 'pong');
      case 'status': return data(id, status());
      case 'settings': return data(id, settings());
      case 'sub': setSub(+a.ms || 0, a.fast !== undefined ? +a.fast : undefined); return ok(id, 'status push on');
      case 'logs': return data(id, { latest: S.seq, lines: ['DEMO: ' + new Date().toLocaleTimeString() + ' RPM ' + Math.round(S.rpm) + ' SPD ' + S.spd.toFixed(0)] });
      case 'gauge': S.page = +a.p || 0; return ok(id, 'เปลี่ยนหน้าแล้ว');
      case 'theme': S.mode = a.mode; S.theme = a.mode === 'day' ? 'day' : 'night'; return ok(id, 'ธีม: ' + a.mode);
      case 'color': if (a.action === 'reset') S.accent = '#20C9EB'; else if (a.accent) S.accent = a.accent; return ok(id, 'บันทึกสีแล้ว');
      case 'lcd': return ok(id, 'บันทึก LCD แล้ว');
      case 'language': S.lang = a.language || 'th'; return ok(id, 'ภาษา: ' + S.lang);
      case 'save': return ok(id, 'บันทึกค่าแล้ว');
      case 'resetsettings': return ok(id, 'คืนค่าเริ่มต้นแล้ว');
      case 'cal': return ok(id, a.a === 'start' ? 'เริ่มสอบเทียบ (จำลอง)' : 'ยกเลิกแล้ว');
      case 'gpssrc': S.gpsSource = +a.mode || 0; return ok(id, 'เปลี่ยนแหล่ง GPS แล้ว');
      case 'wifi': return a.on === '1' ? fail(id, 410, 'เฟิร์มแวร์นี้ไม่มี Wi-Fi แล้ว ใช้บลูทูธแทน') : ok(id, 'Wi-Fi OFF');
      case 'fw':
        if (a.a === 'info') return data(id, { ota: true, slot: 1900544, active: !!S.fw, got: S.fw ? S.fw.got : 0 });
        if (a.a === 'begin') { if (+a.size > 1900544) return fail(id, 413, 'ไฟล์ใหญ่เกินช่อง'); S.fw = { got: 0, total: +a.size }; return ok(id, 'begin'); }
        if (a.a === 'data') { if (!S.fw) return fail(id, 409, 'ยังไม่ได้เริ่ม'); if (+a.off !== S.fw.got) return fail(id, 409, 'off ' + S.fw.got);
          S.fw.got += atob(a.d || "").length; return data(id, { got: S.fw.got }); }
        if (a.a === 'end') { const okk = S.fw && S.fw.got === S.fw.total; S.fw = null; return okk ? ok(id, 'อัปเดตสำเร็จ เกจกำลังรีสตาร์ท') : fail(id, 400, 'ข้อมูลไม่ครบ'); }
        S.fw = null; return ok(id, 'aborted');
      case 'glog': S.glog = a.a === 'start'; return ok(id, S.glog ? 'เริ่มบันทึก GPS' : 'หยุดบันทึก GPS');
      case 'race': return ok(id, 'บันทึกการตั้งค่าแข่งแล้ว');
      case 'dtc':
        if (a.a === 'read') { S.dtcStatus = 'READ OK · ไม่พบโค้ด'; S.dtcDone = 22; return ok(id, 'อ่านแล้ว ไม่พบโค้ดเสีย'); }
        if (a.a === 'scan') { S.scan = true; S.dtcDone = 0; const t = setInterval(() => { S.dtcDone++; if (S.dtcDone >= 22) { S.scan = false; S.dtcStatus = 'SCAN OK · ไม่พบโค้ด'; clearInterval(t); } }, 150); return ok(id, 'เริ่มสแกน'); }
        if (a.a === 'clear') {
          S.clr = 'RUNNING'; setTimeout(() => { S.clr = 'ECU ACK 60 03; RE-READING'; S.scan = true; S.dtcDone = 0;
            const t = setInterval(() => { S.dtcDone++; if (S.dtcDone >= 22) { S.scan = false; S.dtcStatus = 'SCAN OK · ไม่พบโค้ด'; clearInterval(t); } }, 80); }, 500);
          return ok(id, 'กำลังลบโค้ด...');
        }
        if (a.a === 'next') { S.dtcPage = S.dtcPage % 11 + 1; return ok(id, 'หน้า ' + S.dtcPage); }
        if (a.a === 'report') return stream(id, ['K58 DTC REPORT (จำลอง)', 'ECU 0102B90D01', 'ไม่พบโค้ดเสีย'], 'K58_DTC_RAW_REPORT.txt');
        return fail(id, 403, 'ลบโค้ดถูกล็อกไว้ในเฟิร์มแวร์');
      case 'csv':
        if (a.w === 'track') { const p = ['utc_ms,latitude,longitude,speed_kmh,course_deg']; for (let i = 0; i < 40; i++) p.push(Date.now() + i * 100 + ',' + (S.lat + i * 1e-4).toFixed(7) + ',' + S.lon.toFixed(7) + ',' + (40 + i).toFixed(1) + ',90.0'); return stream(id, p, 'K58_GPS_TRACK.csv'); }
        return stream(id, ['type,utc_ms,session_or_lap,profile,t_0_60,t_0_80,t_0_100,t_201m,t_402m', 'drag,' + Date.now() + ',1,0,4.21,6.88,10.40,9.95,15.82', 'lap,' + Date.now() + ',1,,,,,,,61.234'], 'K58_RACE_HISTORY.csv');
      case 'uistate': return data(id, { page: S.page, slots: S.slots, metrics: ['RPM', 'SPEED', 'AFR', 'IGN', 'INJ', 'TPS', 'TEMP', 'BAT', 'ECU SPD', 'O2 EST', 'TRIM', 'TPS V', 'TPS ANG', 'TRIP', 'TOP', 'MAX RPM'], numAuto: S.numAuto, numColor: S.numColor, tpsDeg: S.tpsDeg, gpsHz: S.gpsHz, t20Off: S.t20Off, mapRec: S.mapRec, afrZoom: 0, raceView: 0, brightness: S.brightness, armPrompt: false, axAuto: S.axAuto, axBin: S.axAuto });
      case 'ui': { const x = +a.a; if (x >= 100) S.page = x - 100; else if (x === 50) S.mapRec = !S.mapRec; else if (x === 44) S.tpsDeg = false; else if (x === 45) S.tpsDeg = true; else if (x >= 30 && x <= 32) S.brightness = x - 30; else if (x === 70) S.t20Off = !S.t20Off; else if (x === 71) S.gpsHz = S.gpsHz === 10 ? 5 : 10; else if (x === 76 || x === 75) S.page = 4; return ok(id, 'ok'); }
      case 'slot': S.slots[+a.s] = +a.m; return ok(id, 'บันทึกช่องแล้ว');
      case 'mapaxes': if (a.a === 'auto') S.axAuto = true; if (a.a === 'adx') S.axAuto = false; return data(id, { auto: S.axAuto, fromBin: S.axAuto, rpm: S.axAuto ? RPM_AX : ADX_R, tps: S.axAuto ? TPS_AX : ADX_T });
      case 'touch':
        if (a.t === 'd') touchX = +a.x;
        if (a.t === 'u' || a.t === 't') { const dx = touchX === null ? 0 : +a.x - touchX; if (dx < -40) S.page = (S.page + 1) % 4; else if (dx > 40) S.page = (S.page + 3) % 4; else S.page = S.page === 4 ? 0 : 4; touchX = null; }
        return ok(id, 'ok');
      case 'screen': {
        drawGauge();
        if (a.s === '1') { const y = Math.max(0, Math.min(239, +a.y || 0)), h = Math.min(+a.h || 48, 240 - y); const bytes = encodeRows(y, h, 1, true); let hs = 2166136261; for (const v of bytes) { hs ^= v; hs = Math.imul(hs, 16777619) >>> 0; } const hx = hs.toString(16).padStart(8, '0'), file = 'scr:320x240:' + y + ':' + h + ':' + hx; if (a.k === hx) return reply(id, { ok: true, same: true, file }); return sendBytes(id, bytes, file); }
        return sendBytes(id, encodeRows(0, 120, 2, false), 'scr:160x120:0:120:00000000');
      }
      case 'ecubin': return data(id, binInfo());
      case 'fsinit': return ok(id, 'พื้นที่พร้อมแล้ว');
      case 'binget': { const parts = []; for (let i = 0; i < 65536; i += 192) parts.push(b64(S.bin.subarray(i, i + 192))); return stream(id, parts, 'gauge.bin', 1); }
      case 'binput':
        if (a.a === 'begin') { S.binGot = new Uint8Array(+a.size || 65536); return ok(id, 'begin'); }
        if (a.a === 'data') { const s = atob(a.d || ''), off = +a.off; for (let i = 0; i < s.length; i++) S.binGot[off + i] = s.charCodeAt(i); return data(id, { got: off + s.length }); }
        if (a.a === 'end') { if (S.binGot) S.bin = S.binGot; S.binGot = null; return data(id, binInfo()); }
        S.binGot = null; return ok(id, 'aborted');
      case 'ecuflash': {
        if (a.a === 'arm') { S.armed = true; return ok(id, 'ปลดล็อกแล้ว (จำลอง)'); }
        if (a.a === 'start') { if (!S.armed) return fail(id, 409, 'กดค้างปลดล็อกก่อน'); S.flash = { klineTxCompiled: true, flashCompiled: true, ff25Accepted: true, armed: true, armPrompt: false, usedThisBoot: true, job: 1, sends: 0, dataFrames: 0, of: 422, phase: 'STARTED', fault: '', step: 'DATA_FRAMES', elapsedMs: 0, lastBefore: '01018586', lastAfter: '', lastVerdict: 'WAITING' }; return reply(id, { ok: true, msg: 'เริ่มแฟลช (จำลอง — ไม่มีอะไรถูกเขียนจริง)' }); }
        if (a.a === 'stop') { if (S.flash) { S.flash.job = 3; S.flash.phase = 'STOPPED'; } return ok(id, 'หยุดแล้ว'); }
        const f = S.flash || { klineTxCompiled: true, flashCompiled: true, ff25Accepted: true, armed: S.armed, armPrompt: false, usedThisBoot: false, job: 0, sends: 0, dataFrames: 0, of: 422, phase: 'IDLE', fault: '', step: '', elapsedMs: 0, lastBefore: '01018586', lastAfter: '', lastVerdict: '' };
        return data(id, Object.assign({}, f, { sends: Math.floor(f.sends), dataFrames: Math.floor(f.sends) }));
      }
      default: return fail(id, 404, 'คำสั่งไม่รู้จัก: ' + cmd);
    }
  }
  rx.writeValueWithResponse = function (v) { inbuf += dec.decode(v, { stream: true }); let i; while ((i = inbuf.indexOf('\n')) >= 0) { const l = inbuf.slice(0, i); inbuf = inbuf.slice(i + 1); if (l) handle(l); } return new Promise(r => setTimeout(r, 3)); };
  rx.writeValue = rx.writeValueWithResponse;
  const svc = { getCharacteristic(u) { return Promise.resolve(u.indexOf('6e400003') === 0 ? tx : rx); } };
  const dev = {
    id: 'DEMO-K58', name: 'K58_GAUGE (จำลอง)', _l: {},
    addEventListener(t, f) { (this._l[t] = this._l[t] || []).push(f); }, removeEventListener(t, f) { this._l[t] = (this._l[t] || []).filter(x => x !== f); },
    gatt: { connected: false, connect() { this.connected = true; return new Promise(r => setTimeout(() => r({ getPrimaryService() { return Promise.resolve(svc); } }), 400)); }, disconnect() { this.connected = false; setSub(0, 0); (dev._l.gattserverdisconnected || []).forEach(f => f({})); } }
  };
  Object.defineProperty(navigator, 'bluetooth', { configurable: true, value: { requestDevice() { return new Promise(r => setTimeout(() => r(dev), 300)); }, getDevices() { return Promise.resolve([dev]); } } });
  setInterval(ride, 77);
  window.K58_DEMO = true;
  // banner so nobody mistakes the demo for a real gauge
  window.addEventListener('DOMContentLoaded', () => {
    const b = document.createElement('div');
    b.textContent = 'โหมดทดลอง · เกจจำลอง';
    b.style.cssText = 'position:fixed;right:8px;top:calc(env(safe-area-inset-top) + 58px);z-index:60;background:#ffb020;color:#000;padding:3px 10px;border-radius:12px;font:600 11px sans-serif;pointer-events:none;opacity:.9';
    document.body.appendChild(b);
  });
})();
