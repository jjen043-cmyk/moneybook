/* ===== แอปแจกฟรี: เก็บข้อมูลในเครื่อง (localStorage) ===== */
/*CORE*/
var API = (function () {
  var KEY = 'moneybook.v2', OLD = 'moneybook.entries.v1';
  var TESS_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  var S = null;
  function fresh() { return { entries: [], debts: [], savings: [], settings: { monthlyIncome: 0 } }; }
  function read() {
    var v = null;
    try { v = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { v = null; }
    if (!v) {
      v = fresh();
      try { var old = JSON.parse(localStorage.getItem(OLD) || '[]'); if (Array.isArray(old)) v.entries = old; } catch (e) {}
    }
    v.entries = v.entries || []; v.debts = v.debts || []; v.savings = v.savings || [];
    v.settings = v.settings || { monthlyIncome: 0 };
    S = v;
  }
  function write() { localStorage.setItem(KEY, JSON.stringify(S)); }
  function copy() { return JSON.parse(JSON.stringify(S)); }
  function run(fn) {
    return new Promise(function (res, rej) {
      try { if (!S) read(); fn(); write(); res(copy()); }
      catch (e) { read(); rej(e && e.name === 'QuotaExceededError' ? new Error('พื้นที่เก็บข้อมูลในเบราว์เซอร์เต็ม') : e); }
    });
  }
  function without(list, id) { return list.filter(function (x) { return String(x.id) !== String(id); }); }

  var tess = null;
  function loadTesseract() {
    if (window.Tesseract) return Promise.resolve();
    if (!tess) tess = new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = TESS_URL; s.onload = res;
      s.onerror = function () { tess = null; rej(new Error('โหลดตัวอ่านรูปไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ต')); };
      document.head.appendChild(s);
    });
    return tess;
  }

  return {
    footer: 'ไม่ต้องสมัครสมาชิก · ข้อมูลและรูปของคุณไม่ถูกส่งออกจากเครื่อง',
    load: function () { return run(function () {}); },
    addEntry: function (e) { return run(function () { S.entries.push(Core.cleanEntry(e)); }); },
    deleteEntry: function (id) { return run(function () { Core.deleteEntry(S, id); }); },
    saveDebt: function (d) { return run(function () { Core.upsert(S.debts, Core.cleanDebt(d, d.id ? Core.find(S.debts, d.id) : null)); }); },
    deleteDebt: function (id) { return run(function () { S.debts = without(S.debts, id); }); },
    toggleDebtPaid: function (id, month, today) { return run(function () { Core.togglePaid(S, id, month, today); }); },
    saveSaving: function (x) { return run(function () { Core.upsert(S.savings, Core.cleanSaving(x)); }); },
    deleteSaving: function (id) { return run(function () { S.savings = without(S.savings, id); }); },
    withdrawSaving: function (id, amount, date, note) { return run(function () { Core.withdrawSaving(S, id, amount, date, note); }); },
    saveSettings: function (s) { return run(function () { S.settings.monthlyIncome = Math.max(0, Core.num(s.monthlyIncome)); }); },
    readSlip: function (canvas, today, progress) {
      progress('กำลังโหลดตัวอ่านรูป (ครั้งแรกอาจใช้เวลาสักครู่)…');
      return loadTesseract().then(function () {
        return Tesseract.createWorker(['tha', 'eng'], 1, {
          logger: function (m) { if (m.status === 'recognizing text') progress('กำลังอ่านรูป ' + Math.round(m.progress * 100) + '%'); }
        });
      }).then(function (worker) {
        return worker.recognize(canvas).then(function (r) { worker.terminate(); return parseReceipt(r.data.text, today); });
      });
    },
    exportData: function () { if (!S) read(); return copy(); },
    restore: function (data) {
      return run(function () {
        var added = 0;
        function merge(key, clean) {
          (Array.isArray(data[key]) ? data[key] : []).forEach(function (x) {
            if (!x || !x.id || Core.find(S[key], x.id)) return;
            try { var c = clean(x); c.id = String(x.id); if (x.paid) c.paid = x.paid; if (x.createdAt) c.createdAt = x.createdAt; S[key].push(c); added++; } catch (e) {}
          });
        }
        if (Array.isArray(data)) data = { entries: data };
        merge('entries', Core.cleanEntry);
        merge('debts', function (x) { return Core.cleanDebt(x, null); });
        merge('savings', Core.cleanSaving);
        if (data.settings && !(S.settings.monthlyIncome > 0)) S.settings.monthlyIncome = Math.max(0, Core.num(data.settings.monthlyIncome));
        API.lastRestored = added;
      });
    }
  };
})();

/* ปุ่มติดตั้ง / ออฟไลน์ / เครื่องมือสำรองข้อมูล */
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var evt = null;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); evt = e; $('installBtn').style.display = 'block'; });
  $('installBtn').onclick = function () { if (!evt) return; evt.prompt(); evt.userChoice.then(function () { evt = null; $('installBtn').style.display = 'none'; }); };
  var standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (/iphone|ipad|ipod/i.test(navigator.userAgent) && !standalone) $('iosHint').style.display = 'block';
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {});

  function today() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function download(name, text, mime) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: mime })); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
  }
  function say(t, err) { window.MB.setMsg('toolMsg', t, err); }
  $('btnCsv').onclick = function () {
    var S = API.exportData();
    if (!S.entries.length && !S.debts.length && !S.savings.length) return say('ยังไม่มีข้อมูลให้ส่งออก', true);
    var q = function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; };
    var lines = ['รายรับรายจ่าย', 'วันที่,ประเภท,หมวดหมู่,จำนวนเงิน,บันทึก'];
    S.entries.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).forEach(function (e) {
      lines.push([e.date, e.type === 'income' ? 'รายรับ' : 'รายจ่าย', e.category, Number(e.amount).toFixed(2), e.note].map(q).join(','));
    });
    lines.push('', 'หนี้สิน', 'ชื่อ,ประเภท,ค่างวดต่อเดือน,ครบกำหนดวันที่,ยอดคงเหลือ,ดอกเบี้ย(%ต่อปี),เหลือ(งวด),หมายเหตุ');
    S.debts.forEach(function (d) { lines.push([d.name, d.kind, d.payment, d.dueDay || '', d.balance, d.rate || '', d.monthsLeft || '', d.note].map(q).join(',')); });
    lines.push('', 'เงินเก็บ', 'ชื่อ,ประเภท,ยอดปัจจุบัน,เป้าหมาย,หมายเหตุ');
    S.savings.forEach(function (x) { lines.push([x.name, x.kind, x.balance, x.goal || '', x.note].map(q).join(',')); });
    download('บัญชีเงิน-' + today() + '.csv', '﻿' + lines.join('\r\n'), 'text/csv;charset=utf-8');
    say('ส่งออกไฟล์แล้ว เปิดด้วย Excel หรือ Google Sheets ได้');
  };
  $('btnBackup').onclick = function () {
    download('สำรอง-บัญชีเงิน-' + today() + '.json', JSON.stringify({ app: 'moneybook', version: 2, data: API.exportData() }), 'application/json');
    say('สำรองข้อมูลแล้ว เก็บไฟล์นี้ไว้ในที่ปลอดภัย เช่น Google Drive');
  };
  $('btnRestore').onclick = function () { $('restoreFile').value = ''; $('restoreFile').click(); };
  $('restoreFile').onchange = function () {
    var f = this.files[0]; if (!f) return;
    f.text().then(function (t) {
      var j = JSON.parse(t);
      return API.restore(j.data || j);
    }).then(function (s) {
      window.MB.reload(s); say('กู้คืนแล้ว เพิ่ม ' + API.lastRestored + ' รายการ');
    }).catch(function (e) { say('กู้คืนไม่สำเร็จ: ' + (e && e.message ? e.message : e), true); });
  };
})();
