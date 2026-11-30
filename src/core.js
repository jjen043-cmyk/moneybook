/* ===== กฎข้อมูลที่ใช้ร่วมกัน (แอปแจกฟรีและแอป Google Sheets ใช้โค้ดชุดเดียวกัน) ===== */
var Core = (function () {
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function num(v) { v = Number(v); return isFinite(v) ? v : 0; }
  function money2(v) { return Math.round(Math.abs(num(v)) * 100) / 100; }
  function str(v, n) { return String(v == null ? '' : v).trim().slice(0, n); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function isDate(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s)); }
  function find(list, id) { for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(id)) return list[i]; return null; }
  function upsert(list, obj) {
    for (var i = 0; i < list.length; i++) if (String(list[i].id) === String(obj.id)) { list[i] = obj; return obj; }
    list.push(obj); return obj;
  }

  function cleanEntry(e) {
    var amount = money2(e.amount);
    if (!(amount > 0)) throw new Error('จำนวนเงินต้องมากกว่า 0');
    if (!isDate(e.date)) throw new Error('วันที่ไม่ถูกต้อง');
    return {
      id: str(e.id, 40) || uid(), type: e.type === 'income' ? 'income' : 'expense', amount: amount,
      category: str(e.category, 60) || 'อื่น ๆ', date: String(e.date), note: str(e.note, 120), ref: str(e.ref, 40),
      createdAt: num(e.createdAt) || Date.now()
    };
  }

  /* ค่างวดแต่ละงวด (กรณีแต่ละงวดไม่เท่ากัน) เก็บเป็นข้อความ เว้นวรรคคั่น */
  function schedOf(d) {
    return String(d.schedule == null ? '' : d.schedule).replace(/(\d),(?=\d{3}(?!\d))/g, '$1').split(/[\s,;|]+/)
      .filter(function (x) { return x !== ''; }).map(function (x) { return money2(x); })
      .filter(function (x) { return x > 0; }).slice(0, 120);
  }
  function monthOf(v) { var m = String(v == null ? '' : v).match(/^(\d{4})-(\d{2})/); return m ? m[1] + '-' + m[2] : ''; }
  function cleanDebt(d, existing) {
    var name = str(d.name, 60);
    if (!name) throw new Error('กรุณาใส่ชื่อหนี้');
    var payment = money2(d.payment);
    if (!(payment > 0)) throw new Error('ค่างวดต่อเดือนต้องมากกว่า 0');
    var due = Math.round(num(d.dueDay));
    return {
      id: str(d.id, 40) || uid(), name: name, kind: str(d.kind, 40) || 'อื่น ๆ', payment: payment,
      dueDay: due >= 1 && due <= 31 ? due : 0, balance: money2(d.balance),
      rate: Math.min(100, Math.round(Math.abs(num(d.rate)) * 100) / 100),
      monthsLeft: Math.max(0, Math.round(num(d.monthsLeft))), term: Math.max(0, Math.round(num(d.term))), schedule: schedOf(d).join(' '), startMonth: monthOf(d.startMonth), note: str(d.note, 120),
      paid: existing ? (existing.paid || {}) : {}, createdAt: existing ? existing.createdAt : Date.now()
    };
  }

  function cleanSaving(s) {
    var name = str(s.name, 60);
    if (!name) throw new Error('กรุณาใส่ชื่อบัญชีหรือแหล่งเงินเก็บ');
    return {
      id: str(s.id, 40) || uid(), name: name, kind: str(s.kind, 40) || 'อื่น ๆ', balance: money2(s.balance),
      goal: money2(s.goal), note: str(s.note, 120), updatedAt: Date.now()
    };
  }

  /* เบิกเงินเก็บมาใช้ = หักยอดเงินเก็บ + บันทึกเป็นรายรับหมวด "เบิกเงินเก็บ" (ref = id ของเงินเก็บ) */
  function withdrawSaving(S, id, amount, date, note) {
    var x = find(S.savings, id);
    if (!x) throw new Error('ไม่พบเงินเก็บรายการนี้');
    var amt = money2(amount);
    if (!(amt > 0)) throw new Error('จำนวนเงินต้องมากกว่า 0');
    if (amt > money2(x.balance) + 0.001) throw new Error('ยอดที่เบิกมากกว่าเงินเก็บที่มีอยู่ (' + money2(x.balance) + ' บาท)');
    var n = str(note, 80);
    var e = cleanEntry({ type: 'income', amount: amt, category: 'เบิกเงินเก็บ', date: date, note: 'เบิกจาก ' + x.name + (n ? ' · ' + n : ''), ref: x.id });
    x.balance = Math.round((num(x.balance) - amt) * 100) / 100; x.updatedAt = Date.now();
    S.entries.push(e);
  }
  /* ลบรายการ ถ้าเป็นรายการเบิกเงินเก็บ ให้คืนยอดเข้าเงินเก็บเดิม */
  function deleteEntry(S, id) {
    var e = find(S.entries, id);
    if (!e) return;
    if (e.category === 'เบิกเงินเก็บ' && e.ref) {
      var x = find(S.savings, e.ref);
      if (x) { x.balance = Math.round((num(x.balance) + num(e.amount)) * 100) / 100; x.updatedAt = Date.now(); }
    }
    S.entries = S.entries.filter(function (y) { return String(y.id) !== String(id); });
  }

  /* กด "จ่ายแล้ว" = บันทึกรายจ่ายหมวดชำระหนี้ + ลดยอดหนี้คงเหลือ (หักดอกเบี้ยรายเดือนก่อน)
     กดอีกครั้ง = ยกเลิก คืนค่าทุกอย่างกลับเหมือนเดิม */
  function togglePaid(S, id, month, today) {
    var d = find(S.debts, id);
    if (!d) throw new Error('ไม่พบรายการหนี้นี้');
    if (!/^\d{4}-\d{2}$/.test(String(month))) throw new Error('เดือนไม่ถูกต้อง');
    d.paid = d.paid || {};
    var p = d.paid[month];
    if (p) {
      S.entries = S.entries.filter(function (e) { return String(e.id) !== String(p.entryId); });
      d.balance = Math.round((num(d.balance) + num(p.principal)) * 100) / 100;
      if (p.dec) d.monthsLeft = num(d.monthsLeft) + 1;
      delete d.paid[month];
      return;
    }
    var date = isDate(today) && String(today).slice(0, 7) === month ? String(today) : month + '-' + pad2(Math.min(d.dueDay || 1, 28));
    var sch = schedOf(d), term = Math.round(num(d.term)), k = term - Math.round(num(d.monthsLeft)), sm = monthOf(d.startMonth);
    if (sm) k = (Number(month.slice(0, 4)) - Number(sm.slice(0, 4))) * 12 + Number(month.slice(5, 7)) - Number(sm.slice(5, 7));
    var amt = (sch.length && term > 0 && k >= 0 && k < sch.length) ? sch[k] : d.payment;
    var entry = cleanEntry({ type: 'expense', amount: amt, category: 'ชำระหนี้', date: date, note: 'ผ่อน ' + d.name });
    S.entries.push(entry);
    var interest = num(d.balance) * num(d.rate) / 1200;
    var principal = Math.round(Math.min(num(d.balance), Math.max(0, num(amt) - interest)) * 100) / 100;
    d.balance = Math.round((num(d.balance) - principal) * 100) / 100;
    var dec = num(d.monthsLeft) > 0;
    if (dec) d.monthsLeft = num(d.monthsLeft) - 1;
    d.paid[month] = { entryId: entry.id, principal: principal, dec: dec };
  }

  return {
    uid: uid, num: num, find: find, upsert: upsert, cleanEntry: cleanEntry, cleanDebt: cleanDebt,
    cleanSaving: cleanSaving, togglePaid: togglePaid, withdrawSaving: withdrawSaving, deleteEntry: deleteEntry
  };
})();
