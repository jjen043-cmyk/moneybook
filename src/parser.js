/* ตัวแยกยอดเงิน วันที่ ประเภท หมวดหมู่ และชื่อผู้รับ จากข้อความที่อ่านได้จากสลิป (ปรับตามสลิปจริงของ K+ และ SCB)
   กฎหลัก: สลิปโอนเงิน / จ่ายบิล / ชำระเงิน จากบัญชีของเรา = รายจ่ายเสมอ */
(function (root) {
  var TH_MONTHS = {
    'ม.ค.': 1, 'มกราคม': 1, 'ก.พ.': 2, 'กุมภาพันธ์': 2, 'มี.ค.': 3, 'มีนาคม': 3,
    'เม.ย.': 4, 'เมษายน': 4, 'พ.ค.': 5, 'พฤษภาคม': 5, 'มิ.ย.': 6, 'มิถุนายน': 6,
    'ก.ค.': 7, 'กรกฎาคม': 7, 'ส.ค.': 8, 'สิงหาคม': 8, 'ก.ย.': 9, 'กันยายน': 9,
    'ต.ค.': 10, 'ตุลาคม': 10, 'พ.ย.': 11, 'พฤศจิกายน': 11, 'ธ.ค.': 12, 'ธันวาคม': 12
  };
  var EN_MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
  var MASKED = /(?:[xX%*][\s=\->]*){3,}\d{3,}/;                     // เลขบัญชีที่ปิดบัง เช่น xxx-x-x5939-x
  var NOT_PAYEE = /^(บจก|บริษัท|บมจ|หจก|ธ\.|ธนาคาร|biller|รหัส|เลขที่|ref)/i;

  /* ข้อความจาก OCR: เลขไทย, "ํา" แทน "ำ", ตัวอักษรไทยที่ถูกเว้นวรรคทีละตัว */
  function normalize(text) {
    return String(text || '')
      .replace(/[๐-๙]/g, function (d) { return String(d.charCodeAt(0) - 0x0E50); })
      .replace(/ํา/g, 'ำ')
      .replace(/(^|\s)((?:[฀-๿]{1,2}[ \t]){2,}[฀-๿]{1,2})(?=\s|$)/g, function (m, a, b) { return a + b.replace(/[ \t]/g, ''); })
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
    var m, r, i;
    var keys = Object.keys(TH_MONTHS).sort(function (a, b) { return b.length - a.length; });
    for (i = 0; i < keys.length; i++) {                                     // 30 พ.ย. 69 (ทนเศษที่ OCR อ่านเกิน เช่น "พ.ุย:")
      var k = keys[i].replace(/\./g, '[^\\dก-ฮ]{0,3}');
      m = text.match(new RegExp('(\\d{1,2})\\s*' + k + '\\s*(\\d{2,4})'));
      if (m && (r = validDate(toYear(m[2]), TH_MONTHS[keys[i]], Number(m[1])))) return r;
    }
    m = text.match(/(20\d{2})-(\d{1,2})-(\d{1,2})/);                         // 2026-11-30
    if (m && (r = validDate(Number(m[1]), Number(m[2]), Number(m[3])))) return r;
    m = text.match(/(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);           // 30/11/2569
    if (m && (r = validDate(toYear(m[3]), Number(m[2]), Number(m[1])))) return r;
    m = text.match(/(\d{1,2})\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*(\d{2,4})/i); // 30 Nov 2026
    if (m && (r = validDate(toYear(m[3]), EN_MONTHS[m[2].toLowerCase()], Number(m[1])))) return r;
    m = text.match(/(?:^|[^\d])(20\d{2})(\d{2})(\d{2})\d{4,}/);              // เลขอ้างอิงที่ขึ้นต้นด้วยวันที่ เช่น 20261128...
    if (m && (r = validDate(Number(m[1]), Number(m[2]), Number(m[3])))) return r;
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
    var KEY = /(จำนวนเงิน|จำนวน|ยอดเงิน|ยอดชำระ|ยอดสุทธิ|ยอดรวม|รวมทั้งสิ้น|รวมสุทธิ|รวมเงิน|ทั้งหมด|grand\s*total|total|amount|net)/i;
    var SKIP = /(ค่าธรรมเนียม|fee|เลขที่|ref|รหัส|บัญชี|account|โทร|tel|vat\s*no|tax\s*id|ทอน|change|เงินสด|cash)/i;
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
      if (SKIP.test(l) || MASKED.test(l)) return;
      numbersIn(l).forEach(function (c) { if (c.dec && c.v > best && c.v < 10000000) best = c.v; });
    });
    return best || null;
  }

  /* ตัดเศษที่ OCR อ่านจากไอคอนหน้าชื่อ เช่น "@", "๐", "EE", "Wal." */
  function cleanName(s) {
    var t = String(s || '').replace(/[|“”"'’]/g, ' ').trim().split(/\s+/);
    while (t.length > 1 && (t[0].length <= 2 || /^[A-Za-z]{2}\.?$/.test(t[0]) || /^[A-Za-z]{3}\.$/.test(t[0]) || /^[^\wก-๙]+$/.test(t[0]) || /[%()\[\]{}=@#~^*<>|\\]/.test(t[0]))) t.shift();
    return t.join(' ').replace(/[\s,.;:]+$/, '').slice(0, 60);
  }
  function nameKey(s) { // คำไทยที่ยาวที่สุดในชื่อ (ใช้เทียบว่าเป็นชื่อเดียวกันไหม)
    var w = (String(s).match(/[ก-๙]{4,}/g) || []).filter(function (x) { return !/^(นางสาว|ธนาคาร)$/.test(x); });
    return w.sort(function (a, b) { return b.length - a.length; })[0] || '';
  }

  /* หาผู้รับเงิน: SCB = บรรทัด "ไปยัง", K+ = บรรทัดถัดจากเลขบัญชีผู้โอน */
  function findParties(lines) {
    var payee = '', payeeBank = '', sender = '', i;
    for (i = 0; i < lines.length; i++) {
      var m = lines[i].match(/^(?:.{0,3}\s)?[ไโใ]ปยัง\s*[:：]?\s*(.*)$/) || lines[i].match(/^(?:(?:to|merchant)\b|ถึง|ผู้รับ|ชื่อร้าน)\s*[:：]?\s*(.+)$/i);
      if (m) { payee = cleanName(m[1] || lines[i + 1] || ''); break; }
    }
    for (i = 0; i < lines.length; i++) {
      var s = lines[i].match(/^(?:.{0,3}\s)?จาก\s*[:：]?\s*(.+)$/);
      if (s) { sender = cleanName(s[1]); break; }
    }
    if (!payee) {
      for (i = 0; i < lines.length; i++) {
        if (!MASKED.test(lines[i])) continue;
        if (!sender) sender = cleanName(lines[i - 2] && /^ธ\.|ธนาคาร/.test(lines[i - 1] || '') ? lines[i - 2] : lines[i - 1] || '');
        var j = i + 1;
        while (j < lines.length && cleanName(lines[j]).length < 3) j++;
        var first = cleanName(lines[j] || '');
        if (!first || NOT_PAYEE.test(first) || /^จำนวน/.test(first)) break;
        payee = first;
        var next = cleanName(lines[j + 1] || '');
        if (/^ธ\.|ธนาคาร/.test(next)) payeeBank = next;
        else if (next && next.length <= 30 && !/\d{3,}/.test(next) && !NOT_PAYEE.test(next) && !/^จำนวน/.test(next) && !MASKED.test(next)) payee += ' ' + next;
        break;
      }
    }
    if (!payee) { // ใบเสร็จร้านค้า: บรรทัดแรก ๆ ที่เป็นชื่อ (มักเป็นชื่อร้าน)
      var NOT_NAME = /(สำเร็จ|ยอด|จำนวน|รวม|total|receipt|ใบเสร็จ|slip|สาขา|branch|tax|vat|วันที่|date)/i;
      for (i = 0; i < Math.min(lines.length, 5); i++) {
        var l = cleanName(lines[i]);
        if (l.length >= 3 && !/\d{3,}/.test(l) && !NOT_NAME.test(l) && !MASKED.test(l)) { payee = l; break; }
      }
    }
    var key = nameKey(sender);
    return { payee: payee, payeeBank: payeeBank, self: !!(key && payee.indexOf(key) >= 0) };
  }

  function categoryOf(t) {
    t = t.toLowerCase();
    var rules = [
      ['ชำระหนี้', /(สินเช|เงินกู้|ผ่อน|ค่างวด|บัตรเครดิต|credit\s*card|loan|ลีสซิ่ง|leasing|ไฟแนนซ์|finance|\bktc\b|aeon|อิออน|first\s*choice|umay|ยูเมะ|cardx)/],
      ['อาหารและเครื่องดื่ม', /(line\s?man|ไลน์แมน|grab\s?food|foodpanda|robinhood|ร้านอาหาร|อาหาร|กาแฟ|coffee|cafe|คาเฟ่|food|7-?eleven|7-11|เซเว่น|ข้าว|ก๋วยเตี๋ยว|ชา|bakery|kfc|mcdonald|starbucks|อเมซอน|cafe\s?amazon|โลตัส|lotus|big\s?c|บิ๊กซี|makro|แม็คโคร|ท็อปส์|tops)/],
      ['ค่าน้ำค่าไฟ', /(การไฟฟ้า|ไฟฟ้า|ประปา|\bpea\b|\bmea\b|\bpwa\b|ค่าน้ำ|ค่าไฟ)/],
      ['โทรศัพท์/อินเทอร์เน็ต', /(\bais\b|true\s?move|truemove|\bdtac\b|3bb|อินเทอร์เน็ต|internet|โทรศัพท์|mobile)/],
      ['เดินทาง', /(grab|bolt|\bbts\b|\bmrt\b|น้ำมัน|ปตท|\bptt\b|shell|เชลล์|bangchak|บางจาก|caltex|คาลเท็กซ์|esso|เอสโซ่|susco|ซัสโก้|ทางด่วน|easy\s?pass|m-?flow|taxi|แท็กซี่|ที่จอดรถ|parking|วินมอเตอร์ไซค์)/],
      ['สุขภาพ', /(โรงพยาบาล|hospital|คลินิก|clinic|ร้านยา|ร้านขายยา|เภสัช|pharmacy|ทันตกรรม|dental)/],
      ['บันเทิง', /(major|sf\s?cinema|โรงภาพยนตร์|cinema|netflix|spotify|youtube|เกม|game)/],
      ['ที่พัก/ค่าเช่า', /(ค่าเช่า|ค่าห้อง|หอพัก|อพาร์ทเม้นท์|apartment|condo|คอนโด|rent)/],
      ['ช้อปปิ้ง', /(shopee|lazada|amazon|central|เซ็นทรัล|uniqlo|robinson|โรบินสัน|ห้าง|mall)/]
    ];
    for (var i = 0; i < rules.length; i++) if (rules[i][1].test(t)) return rules[i][0];
    return '';
  }

  function parseReceipt(text, today) {
    var lines = normalize(text).split(/\r?\n/).map(function (l) { return l.replace(/\s{2,}/g, ' ').trim(); }).filter(String);
    var joined = lines.join('\n');
    var head = lines.slice(0, 6).join(' ');
    var plain = joined.replace(/ผู้รับเงิน/g, '');
    var isTransfer = /โอนเงิน/.test(head);
    var outgoing = /(โอนเงินสำเร็จ|จ่ายบิล|ชำระเงิน|ชำระบิล|เติมเงิน|ถอนเงิน|ซื้อสำเร็จ|payment|paid|transfer)/i.test(head);
    var incoming = !outgoing && /(รับเงินสำเร็จ|ได้รับเงิน|เงินเข้า|รับโอน|received|incoming|deposit)/i.test(plain);
    var type = incoming ? 'income' : 'expense';
    var p = findParties(lines);
    var category, note = p.payee;
    if (type === 'income') {
      category = /(เงินเดือน|salary|payroll)/i.test(joined) ? 'เงินเดือน' : /(โบนัส|bonus)/i.test(joined) ? 'โบนัส' : 'อื่น ๆ';
    } else if (p.self) {
      category = 'โอนเข้าบัญชีตัวเอง';
      note = 'โอนเข้าบัญชีตัวเอง' + (p.payeeBank ? ' ' + p.payeeBank : '');
    } else {
      category = categoryOf(p.payee) || (isTransfer ? 'โอนเงิน' : '') || categoryOf(joined.replace(/ธ\.\S+|ธนาคาร\S*/g, '')) || 'อื่น ๆ';
      if (isTransfer && note && category === 'โอนเงิน') note = 'โอนให้ ' + note;
    }
    return {
      type: type,
      amount: parseAmount(lines),
      date: parseDate(joined) || today,
      category: category,
      note: (note || '').slice(0, 60)
    };
  }

  root.parseReceipt = parseReceipt;
  if (typeof module !== 'undefined' && module.exports) module.exports = { parseReceipt: parseReceipt, normalize: normalize };
})(typeof window !== 'undefined' ? window : this);
