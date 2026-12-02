/* Email sent to Tulip when a customer submits a box. Shared by Apps Script and the dev server. */
var Mail = (function () {
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function ils(n) { return '₪' + Math.round(n).toLocaleString('he-IL'); }

  function ref(body) {
    var s = (body.contact && body.contact.company || 'x') + body.qty + body.boxId + (body.items || []).join();
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return 'MM-' + h.toString(36).toUpperCase().slice(0, 6);
  }

  function subject(body) {
    var c = body.contact || {};
    return 'מארז חדש מהבונה: ' + (c.company || c.name || 'לקוח') + ' · ' + body.qty + ' מארזים';
  }

  function render(catalog, body, q) {
    var m = {};
    catalog.forEach(function (i) { m[i.id] = i; });
    var c = body.contact || {};
    var box = m[body.boxId];
    var counts = {};
    body.items.forEach(function (id) { counts[id] = (counts[id] || 0) + 1; });
    var rows = Object.keys(counts).map(function (id) {
      return '<tr><td style="padding:6px 0;border-bottom:1px solid #e4e3e1">' + esc(m[id].name) +
        (m[id].sheetName && m[id].sheetName !== m[id].name ? ' <span style="color:#58595b">(' + esc(m[id].sheetName) + ')</span>' : '') +
        '</td><td style="padding:6px 0;border-bottom:1px solid #e4e3e1;text-align:left">' + counts[id] + '</td></tr>';
    }).join('');
    var label = body.label ? '<p><b>תווית אישית:</b> ' + esc(body.label) + '</p>' : '';
    return '<div dir="rtl" style="font-family:Arial,sans-serif;color:#000;max-width:620px">' +
      '<h2 style="font-weight:normal;border-bottom:2px solid #b2955b;padding-bottom:8px">מארז חדש מהבונה · ' + esc(ref(body)) + '</h2>' +
      '<p><b>' + esc(c.name) + '</b>, ' + esc(c.company) + '<br>' + esc(c.phone) + ' · ' + esc(c.email) + '</p>' +
      (c.note ? '<p style="background:#e2dbc6;padding:10px"><b>הערה:</b> ' + esc(c.note) + '</p>' : '') +
      '<p><b>אריזה:</b> ' + esc(box.name) + ' (' + box.w + '×' + box.d + '×' + box.h + ' ס"מ)' +
      (box.unconfirmed ? ' <span style="color:#a33">· מידות לא מאושרות</span>' : '') + '</p>' +
      '<table style="width:100%;border-collapse:collapse"><tr><th style="text-align:right">פריט</th><th style="text-align:left">כמות במארז</th></tr>' + rows + '</table>' + label +
      '<table style="width:100%;margin-top:16px;border-collapse:collapse;background:#f6f4ee">' +
      '<tr><td style="padding:8px">תקציב שהלקוח ביקש למארז</td><td style="padding:8px;text-align:left">' + ils(body.budget) + ' לפני מע"מ</td></tr>' +
      '<tr><td style="padding:8px">עלות מארז (מחירון)</td><td style="padding:8px;text-align:left">' + ils(q.unit) + ' לפני מע"מ</td></tr>' +
      '<tr><td style="padding:8px">כמות</td><td style="padding:8px;text-align:left">' + q.qty + '</td></tr>' +
      '<tr><td style="padding:8px"><b>סה"כ</b></td><td style="padding:8px;text-align:left"><b>' + ils(q.total) + '</b> לפני מע"מ · ' + ils(q.totalVat) + ' כולל מע"מ</td></tr>' +
      '</table>' +
      '<p style="color:#58595b;font-size:12px">הלקוח ראה רק את הסכום הכולל. המחיר לפי הגיליון "מוצרי מארזים". נשלח מבונה המארזים.</p></div>';
  }

  return { render: render, subject: subject, ref: ref };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Mail;
