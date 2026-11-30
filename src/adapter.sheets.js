/* ===== แอปส่วนตัว: เก็บข้อมูลใน Google Sheets ผ่าน Apps Script ===== */
var API = (function () {
  function call(fn) {
    var args = Array.prototype.slice.call(arguments, 1);
    return new Promise(function (res, rej) {
      var r = google.script.run.withSuccessHandler(res).withFailureHandler(rej);
      r[fn].apply(r, args);
    });
  }
  return {
    footer: 'ข้อมูลเก็บใน Google Sheets ของคุณ',
    load: function () { return call('getState'); },
    addEntry: function (e) { return call('addEntry', e); },
    deleteEntry: function (id) { return call('deleteEntry', id); },
    saveDebt: function (d) { return call('saveDebt', d); },
    deleteDebt: function (id) { return call('deleteDebt', id); },
    toggleDebtPaid: function (id, month, today) { return call('toggleDebtPaid', id, month, today); },
    saveSaving: function (x) { return call('saveSaving', x); },
    deleteSaving: function (id) { return call('deleteSaving', id); },
    withdrawSaving: function (id, amount, date, note) { return call('withdrawSaving', id, amount, date, note); },
    saveSettings: function (s) { return call('saveSettings', s); },
    readSlip: function (canvas, today, progress) {
      progress('กำลังอ่านรูป อาจใช้เวลาสักครู่…');
      return call('readImage', canvas.toDataURL('image/jpeg', 0.85).split(',')[1], 'image/jpeg');
    },
    onLoaded: function (S) {
      var a = document.getElementById('sheetLink');
      if (S.sheetUrl) { a.href = S.sheetUrl; a.style.display = 'block'; }
    }
  };
})();
