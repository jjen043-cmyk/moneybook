/* ตัวแยกยอดเงิน วันที่ หมวดหมู่ และชื่อร้าน จากข้อความที่อ่านได้จากสลิป/ใบเสร็จ
   (ปรับมาจาก Code.gs เดิม ให้ทำงานในเบราว์เซอร์ได้เลย) */
(function (root) {
  var TH_MONTHS = {
    'ม.ค.': 1, 'มกราคม': 1, 'ก.พ.': 2, 'กุมภาพันธ์': 2, 'มี.ค.': 3, 'มีนาคม': 3,
    'เม.ย.': 4, 'เมษายน': 4, 'พ.ค.': 5, 'พฤษภาคม': 5, 'มิ.ย.': 6, 'มิถุนายน': 6,
    'ก.ค.': 7, 'กรกฎาคม': 7, 'ส.ค.': 8, 'สิงหาคม': 8, 'ก.ย.': 9, 'กันยายน': 9,
    'ต.ค.': 10, 'ตุลาคม': 10, 'พ.ย.': 11, 'พฤศจิกายน': 11, 'ธ.ค.': 12, 'ธันวาคม': 12
  };
  var EN_MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

  /* ข้อความจาก OCR มักมีช่องว่างแทรกระหว่างตัวอักษรไทย และอาจเป็นเลขไทย */
  function normalize(text) {
    return String(text || '')
      .replace(/[๐-๙]/g, function (d) { return String(d.charCodeAt(0) - 0x0E50); })
      .replace(/([฀-๿])[ \t]+(?=[฀-๿])/g, '$1')
      .replace(/(\d)[ \t]*([,.])[ \t]*(\d)/g, '$1$2$3');
  }

  function toYear(y) {
    y = Number(y);
    if (y < 100) y = y >= 50 ? 2500 + y : 2000 + y; // 69 = พ.ศ. 2569, 26 = ค.ศ. 2026
    if (y > 2400) y -= 543;                           // พ.ศ. -> ค.ศ.
    return y;
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function validDate(y, m, d) {
    if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2000 && y <= 2100)) return null;
    return y + '-' + pad2(m) + '-' + pad2(d);
  }

  function parseDate(text) {
    var m, r;
    m = text.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);           // 30/11/2569
    if (m && (r = validDate(toYear(m[3]), Number(m[2]), Number(m[1])))) return r;
    m = text.match(/(20\d{2})-(\d{1,2})-(\d{1,2})/);                         // 2026-11-30
    if (m && (r = validDate(Number(m[1]), Number(m[2]), Number(m[3])))) return r;
    var keys = Object.keys(TH_MONTHS).sort(function (a, b) { return b.length - a.length; });
    for (var i = 0; i < keys.length; i++) {                                  // 30 พ.ย. 69
      var k = keys[i].replace(/\./g, '\\.\\s?');
      m = text.match(new RegExp('(\\d{1,2})\\s*' + k + '\\s*(\\d{2,4})'));
      if (m && (r = validDate(toYear(m[2]), TH_MONTHS[keys[i]], Number(m[1])))) return r;
    }
    m = text.match(/(\d{1,2})\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*(\d{2,4})/i); // 30 Nov 2026
    if (m && (r = validDate(toYear(m[3]), EN_MONTHS[m[2].toLowerCase()], Number(m[1])))) return r;
    return null;
  }

  function numbersIn(line) {
    var out = [], m;
    var re = /(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+\.\d{1,2}|\d+)/g;
    while ((m = re.exec(line))) {
      var s = m[1];
      out.push({ v: Number(s.replace(/,/g, '')), dec: /\.\d{1,2}$/.test(s) || /,/.test(s) });
    }
    return out;
  }

  function parseAmount(lines) {
    var KEY = /(จำนวนเงิน|จํานวนเงิน|จำนวน|ยอดเงิน|ยอดชำระ|ยอดชําระ|ยอดสุทธิ|ยอดรวม|รวมทั้งสิ้น|รวมสุทธิ|รวมเงิน|ทั้งหมด|grand\s*total|total|amount|net)/i;
    var SKIP = /(ค่าธรรมเนียม|fee|เลขที่|ref|บัญชี|account|โทร|tel|vat\s*no|tax\s*id|ทอน|change|เงินสด|cash)/i;
    for (var i = 0; i < lines.length; i++) {
      if (!KEY.test(lines[i]) || SKIP.test(lines[i])) continue;
      var cands = numbersIn(lines[i]).concat(i + 1 < lines.length && !SKIP.test(lines[i + 1]) ? numbersIn(lines[i + 1]) : []);
      cands = cands.filter(function (c) { return c.v > 0 && c.v < 10000000 && (c.dec || c.v < 100000); });
      var withDec = cands.filter(function (c) { return c.dec; });
      var pick = (withDec.length ? withDec : cands)[0];
      if (pick) return pick.v;
    }
    var best = 0; // ไม่เจอคำสำคัญ: เลือกตัวเลขทศนิยมที่มากที่สุด
    lines.forEach(function (l) {
      if (SKIP.test(l)) return;
      numbersIn(l).forEach(function (c) { if (c.dec && c.v > best && c.v < 10000000) best = c.v; });
    });
    return best || null;
  }

  function guessCategory(text, type) {
    var t = text.toLowerCase();
    if (type === 'income') {
      if (/(เงินเดือน|salary|payroll)/.test(t)) return 'เงินเดือน';
      if (/(โบนัส|bonus)/.test(t)) return 'โบนัส';
      return 'อื่น ๆ';
    }
    var rules = [
      ['ค่าน้ำค่าไฟ', /(การไฟฟ้า|ไฟฟ้า|ประปา|\bpea\b|\bmea\b|\bpwa\b|ค่าน้ำ|ค่าไฟ)/],
      ['โทรศัพท์/อินเทอร์เน็ต', /(\bais\b|true\s?move|truemove|\bdtac\b|3bb|อินเทอร์เน็ต|internet|โทรศัพท์|mobile)/],
      ['เดินทาง', /(grab|bolt|lineman|\bbts\b|\bmrt\b|น้ำมัน|ปตท|\bptt\b|shell|bangchak|บางจาก|ทางด่วน|taxi|แท็กซี่|ที่จอดรถ|parking)/],
      ['อาหารและเครื่องดื่ม', /(ร้านอาหาร|อาหาร|กาแฟ|coffee|cafe|คาเฟ่|food|7-eleven|7-11|เซเว่น|ข้าว|ก๋วยเตี๋ยว|ชา|bakery|kfc|mcdonald|starbucks|โลตัส|lotus|big\s?c|makro|แม็คโคร|ท็อปส์|tops)/],
      ['สุขภาพ', /(โรงพยาบาล|hospital|คลินิก|clinic|ร้านยา|pharmacy|ยา|ทันตกรรม|dental)/],
      ['บันเทิง', /(major|sf\s?cinema|โรงภาพยนตร์|cinema|netflix|spotify|youtube|เกม|game)/],
      ['ที่พัก/ค่าเช่า', /(ค่าเช่า|ค่าห้อง|หอพัก|อพาร์ทเม้นท์|apartment|condo|คอนโด|rent)/],
      ['ช้อปปิ้ง', /(shopee|lazada|amazon|central|เซ็นทรัล|uniqlo|robinson|โรบินสัน|ห้าง|mall)/]
    ];
    for (var i = 0; i < rules.length; i++) if (rules[i][1].test(t)) return rules[i][0];
    return 'อื่น ๆ';
  }

  function guessNote(lines) {
    var KEY = /^(?:ไปยัง|ถึง|ผู้รับ|จาก|ชื่อร้าน|(?:to|from|merchant)\b)\s*[:：]?\s*(.*)$/i;
    var NOT_NAME = /(สำเร็จ|ยอด|จำนวน|รวม|total|receipt|ใบเสร็จ|slip|สาขา|branch|tax|vat)/i;
    for (var i = 0; i < lines.length; i++) {
      var m = lines[i].match(KEY);
      if (m) {
        var v = (m[1] || lines[i + 1] || '').trim();
        if (v && !/^\d/.test(v)) return v.slice(0, 40);
      }
    }
    for (var j = 0; j < Math.min(lines.length, 5); j++) { // บรรทัดแรก ๆ ที่เป็นตัวอักษร (มักเป็นชื่อร้าน)
      var l = lines[j].trim();
      if (l.length >= 3 && !/\d{3,}/.test(l) && !NOT_NAME.test(l)) return l.slice(0, 40);
    }
    return '';
  }

  function parseReceipt(text, today) {
    var lines = normalize(text).split(/\r?\n/).map(function (l) { return l.trim(); }).filter(String);
    var joined = lines.join('\n');
    var income = /(รับเงิน|ได้รับเงิน|เงินเข้า|รับโอน|received|deposit|incoming)/i.test(joined);
    var type = income ? 'income' : 'expense';
    return {
      type: type,
      amount: parseAmount(lines),
      date: parseDate(joined) || today,
      category: guessCategory(joined, type),
      note: guessNote(lines)
    };
  }

  root.parseReceipt = parseReceipt;
  if (typeof module !== 'undefined' && module.exports) module.exports = { parseReceipt: parseReceipt, normalize: normalize };
})(typeof window !== 'undefined' ? window : this);
