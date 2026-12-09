// קבלה / אישור קבלת תשלום: תצוגה בטלפון, PDF שנבנה בדפדפן, ושיתוף בוואטסאפ.
// במסמך ללקוח מופיעים רק פרטי התשלום והחוב שלו — בלי עלויות, הוצאות או רווחים.
import { get, h, $, S, ils, ilsT, dmy, dt, toast, sheet } from './core.js';

const docTitle = (d) => d.externalNo ? `קבלה מס׳ ${d.externalNo}` : `${d.title} מס׳ ${d.no}`;
const when = (d) => `${dmy(d.date)}${d.time ? ' בשעה ' + d.time : ''}`;

export function receiptHtml(d) {
  const multi = d.sales > 1 || d.lines.length > 1;
  return h`<div class="receipt ${d.status === 'voided' ? 'voided' : ''}">
    ${d.status === 'voided' ? h`<div class="void-stamp">בוטלה</div>` : ''}
    <div class="rc-head"><b class="rc-biz">${d.business.name}</b>${d.business.id ? h`<span class="tiny">ע.מ./ח.פ. ${d.business.id}</span>` : ''}${d.business.phone ? h`<span class="tiny num">${d.business.phone}</span>` : ''}</div>
    <h2 class="rc-title">${docTitle(d)}</h2>
    ${d.internalOnly && !d.externalNo ? h`<p class="tiny muted rc-c">מסמך פנימי לאישור התשלום — אינו קבלה לצורכי מס</p>` : ''}
    ${d.corrects ? h`<p class="small rc-c" style="color:var(--accent)"><b>מסמך מתקן</b> — מחליף את ${d.title} מס׳ ${d.corrects}, שבוטל. סיבה: ${d.correctReason || ''}</p>` : ''}
    <div class="rc-grid">
      <span>לקוח</span><b>${d.customer.name}</b>
      <span>מועד התשלום</span><b>${when(d)}</b>
      <span>אמצעי תשלום</span><b>${d.method}</b>
      <span>התקבל אצל</span><b>${d.receivedBy}</b>
    </div>
    <div class="rc-sum">
      <div><span>${multi ? 'יתרת חוב כוללת לפני התשלום' : 'יתרת חוב לפני התשלום'}</span>${ils(d.customerBefore)}</div>
      <div class="rc-paid"><span>התקבל</span>${ils(d.amount)}</div>
      <div class="rc-after"><span>${multi ? 'יתרת חוב כוללת אחרי התשלום' : 'יתרת חוב אחרי התשלום'}</span>${ils(d.customerAfter)}</div>
    </div>
    ${d.lines.length ? h`<table class="t rc-lines"><thead><tr><th>עסקה</th>${multi ? h`<th>לפני</th>` : ''}<th>שולם</th><th>${multi ? 'יתרה בעסקה' : 'יתרה'}</th></tr></thead><tbody>
      ${d.lines.map(l => h`<tr><td>${dmy(l.saleDate)} · ${l.product || ''} · ${l.qty} יח׳<div class="tiny muted">סכום העסקה ${ilsT(l.total)}</div>${(l.extras || []).length ? h`<div class="tiny muted">חיובים נוספים: ${l.extras.map(x => `${x.label} ${ilsT(x.amount)}`).join(', ')}</div>` : ''}</td>${multi ? h`<td>${ils(l.before)}</td>` : ''}<td>${ils(l.paid)}</td>
        <td>${l.fullyPaid ? h`<b class="good">שולם במלואו — יתרת העסקה 0 ₪</b>` : ils(l.after)}</td></tr>`)}</tbody></table>` : ''}
    ${d.note ? h`<p class="small">הערה: ${d.note}</p>` : ''}
    <p class="tiny muted">הופק ${dt(d.issuedAt)}${d.retro ? ` · נרשם בדיעבד ב־${dt(d.recordedAt)} על ידי ${d.recordedBy}` : ` · נרשם על ידי ${d.recordedBy}`}${d.approvedBy ? ` · אושר על ידי ${d.approvedBy}` : ''}</p>
    ${d.status === 'voided' ? h`<p class="bad small">הקבלה בוטלה ב־${dt(d.voidedAt)}. סיבה: ${d.voidReason}. יתרת החוב עודכנה בהתאם.</p>` : ''}
    ${d.externalUrl ? h`<p class="small"><a href="${d.externalUrl}" target="_blank" rel="noopener">הקבלה הרשמית המקורית</a></p>` : ''}
  </div>`;
}

export async function receiptView(main, id) {
  const d = await get(`/api/receipts/${id}/doc`);
  main.innerHTML = h`<div class="row" style="margin-bottom:10px"><a class="btn ghost sm" href="#/customer/${d.customerId}">→ ${d.customer.name}</a><span class="grow"></span></div>
    ${receiptHtml(d)}
    <div class="row" style="margin-top:12px;gap:8px"><button class="btn grow" id="pdf">הורדת PDF</button><button class="btn sec grow" id="wa">שיתוף בוואטסאפ</button></div>
    <div id="internal" style="margin-top:12px"></div>`;
  import('./routing.js').then(m => m.receiptInternal($('#internal', main), d.receiptId));
  $('#pdf', main).onclick = () => downloadPdf(d);
  $('#wa', main).onclick = () => shareReceipt(d);
}

// חלון "התשלום התקבל" אחרי שמירה
export function receiptDone(d) {
  const s = sheet('התשלום התקבל', h`<div class="ok-box">${d.customer.name} · ${ils(d.amount)} · ${docTitle(d)}</div>
    <div class="rc-sum"><div><span>יתרה לפני</span>${ils(d.customerBefore)}</div><div class="rc-paid"><span>התקבל</span>${ils(d.amount)}</div><div class="rc-after"><span>יתרה אחרי</span>${ils(d.customerAfter)}</div></div>
    <button class="btn block" id="op">פתיחת קבלה</button>
    <div class="row" style="gap:8px;margin-top:8px"><button class="btn sec grow" id="pdf">הורדת PDF</button><button class="btn sec grow" id="wa">שיתוף בוואטסאפ</button></div>`);
  $('#op', s.el).onclick = () => { s.close(true); location.hash = '#/receipt/' + d.receiptId; };
  $('#pdf', s.el).onclick = () => downloadPdf(d);
  $('#wa', s.el).onclick = () => shareReceipt(d);
}

// ---------- PDF: ציור הקבלה על קנבס (עברית מימין לשמאל) → JPEG → PDF בעמוד A4 ----------
function drawCanvas(d) {
  const W = 1240, H = 1754, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
  x.direction = 'rtl'; x.textAlign = 'right';
  const font = (sz, b = '') => `${b} ${sz}px -apple-system, "Segoe UI", Arial, "Noto Sans Hebrew", sans-serif`;
  const R = W - 100, L = 100; let y = 130;
  const text = (t, sz, opt = {}) => { x.font = font(sz, opt.bold ? 'bold' : ''); x.fillStyle = opt.color || '#111'; x.textAlign = opt.align || 'right'; x.fillText(t, opt.x ?? R, y); x.textAlign = 'right'; };
  const money = (ag) => (ag < 0 ? '-' : '') + new Intl.NumberFormat('he-IL', { maximumFractionDigits: 2 }).format(Math.abs(ag) / 100) + ' ₪';
  const line = (yy = y) => { x.strokeStyle = '#ccc'; x.lineWidth = 2; x.beginPath(); x.moveTo(L, yy); x.lineTo(R, yy); x.stroke(); };
  text(d.business.name, 54, { bold: true });
  if (d.business.id || d.business.phone) { y += 50; text([d.business.id && 'ע.מ./ח.פ. ' + d.business.id, d.business.phone].filter(Boolean).join(' · '), 30, { color: '#555' }); }
  y += 90; text(docTitle(d), 46, { bold: true });
  if (d.internalOnly && !d.externalNo) { y += 46; text('מסמך פנימי לאישור התשלום — אינו קבלה לצורכי מס', 26, { color: '#666' }); }
  if (d.corrects) { y += 46; text(`מסמך מתקן — מחליף את מסמך מס׳ ${d.corrects} שבוטל`, 28, { bold: true, color: '#b45309' }); }
  y += 40; line(); y += 70;
  for (const [k, v] of [['לקוח', d.customer.name], ['מועד התשלום', when(d)], ['אמצעי תשלום', d.method], ['התקבל אצל', d.receivedBy]]) {
    text(k, 32, { color: '#555' }); text(v, 34, { bold: true, x: R - 330 }); y += 60;
  }
  y += 20; line(); y += 80;
  const multi = d.sales > 1 || d.lines.length > 1;
  for (const [k, v, b] of [[multi ? 'יתרת חוב כוללת לפני התשלום' : 'יתרת חוב לפני התשלום', d.customerBefore], ['התקבל', d.amount, 1], [multi ? 'יתרת חוב כוללת אחרי התשלום' : 'יתרת חוב אחרי התשלום', d.customerAfter, 1]]) {
    text(k, 36, { bold: !!b }); text(money(v), 40, { bold: !!b, align: 'left', x: L }); y += 72;
  }
  y += 10; line(); y += 70;
  if (d.lines.length) {
    text('פירוט לפי עסקה', 32, { bold: true }); y += 60;
    for (const l of d.lines) {
      text(`${dmy(l.saleDate)} · ${l.product || ''} · ${l.qty} יח׳ · סכום העסקה ${money(l.total)}`, 28); y += 46;
      if ((l.extras || []).length) { text(`חיובים נוספים: ${l.extras.map(x => `${x.label} ${money(x.amount)}`).join(', ')}`, 24); y += 40; }
      text(`${multi ? `לפני ${money(l.before)} · ` : ''}שולם ${money(l.paid)} · ${l.fullyPaid ? 'שולם במלואו — יתרת העסקה 0 ₪' : 'יתרה בעסקה ' + money(l.after)}`, 28, { color: l.fullyPaid ? '#0a7a3d' : '#333' }); y += 62;
      if (y > H - 300) break;
    }
  }
  if (d.note) { text('הערה: ' + d.note, 26, { color: '#444' }); y += 50; }
  y = H - 170;
  text(`הופק ${dt(d.issuedAt)}${d.retro ? ` · נרשם בדיעבד ב־${dt(d.recordedAt)} על ידי ${d.recordedBy}` : ''}${d.approvedBy ? ` · אושר על ידי ${d.approvedBy}` : ''}`, 24, { color: '#777' });
  if (d.status === 'voided') {
    y += 44; text(`בוטלה ${dt(d.voidedAt)} · סיבה: ${d.voidReason}`, 28, { color: '#b00020', bold: true });
    x.save(); x.translate(W / 2, H / 2); x.rotate(-Math.PI / 7); x.font = font(220, 'bold'); x.fillStyle = 'rgba(200,0,30,0.18)'; x.textAlign = 'center'; x.fillText('בוטלה', 0, 0); x.restore();
  }
  return c;
}
async function pdfBlob(d) {
  const c = drawCanvas(d);
  const jpg = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9))).arrayBuffer());
  const enc = new TextEncoder(); const parts = []; const offs = []; let len = 0;
  const push = (p) => { const b = typeof p === 'string' ? enc.encode(p) : p; parts.push(b); len += b.length; };
  const obj = (n, body, stream) => { offs[n] = len; push(`${n} 0 obj\n${body}\n`); if (stream) { push('stream\n'); push(stream); push('\nendstream\n'); } push('endobj\n'); };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const content = enc.encode('q 595.28 0 0 841.89 0 0 cm /Im0 Do Q');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>');
  obj(4, `<< /Type /XObject /Subtype /Image /Width ${c.width} /Height ${c.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>`, jpg);
  obj(5, `<< /Length ${content.length} >>`, content);
  const xref = len;
  push(`xref\n0 6\n0000000000 65535 f \n${offs.slice(1).map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}
const fileName = (d) => `receipt-${d.externalNo || d.no}.pdf`;

export async function downloadPdf(d) {
  try {
    get(`/api/receipts/${d.receiptId}/doc?download=1`).catch(() => {}); // רישום ההורדה ביומן
    const b = await pdfBlob(d);
    const url = URL.createObjectURL(b);
    const a = document.createElement('a'); a.href = url; a.download = fileName(d); document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60e3);
  } catch (e) { toast('יצירת ה-PDF נכשלה: ' + e.message, true); }
}

const shareText = (d) => [`${docTitle(d)} · ${d.business.name}`, `שלום ${d.customer.name}, התקבל תשלום של ${ilsT(d.amount)} (${d.method}) ב־${when(d)}.`,
  `יתרת חוב לפני: ${ilsT(d.customerBefore)}`, `התקבל: ${ilsT(d.amount)}`, `יתרת חוב אחרי: ${ilsT(d.customerAfter)}`,
  ...d.lines.filter(l => l.fullyPaid).map(l => `עסקה מ־${dmy(l.saleDate)}: שולם במלואו — יתרת העסקה 0 ₪`),
  d.status === 'voided' ? 'הקבלה בוטלה.' : 'תודה!'].join('\n');

export async function shareReceipt(d) {
  get(`/api/receipts/${d.receiptId}/doc?download=1`).catch(() => {});
  try {
    const file = new File([await pdfBlob(d)], fileName(d), { type: 'application/pdf' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: docTitle(d), text: shareText(d) }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  const ph = String(d.customer.phone || '').replace(/\D/g, '').replace(/^0/, '972');
  window.open(`https://wa.me/${ph.length >= 11 ? ph : ''}?text=${encodeURIComponent(shareText(d))}`, '_blank', 'noopener');
}
void S;
