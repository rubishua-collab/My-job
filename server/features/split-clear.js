// ״ניקוי דף״ בתוך מסך הפיצול: מתחילים מחדש באותו תאריך — ״איסוף יומי״ בלבד, ״גביות מיוחדות בכרטיס״ בלבד, או כל הדף.
// לפני הניקוי נשמר עותק מלא (הפיצול + הרשימה המיוחדת של התאריך, כולל ההערות והעריכות האחרונות) שאפשר לפתוח ולשחזר.
// אם שמירת העותק נכשלה — לא מנקים כלום. תחום הניקוי: דף הפיצול הנוכחי בלבד — פיצולים אחרים, דפי גבייה שכבר הופקו,
// סימוני ״נאסף״ וחשבונות הגובים לא נוגעים (שורות שכבר הועברו לאיסוף כבר לא נמצאות בפיצול).
const SCOPES = { daily: 'איסוף יומי', special: 'גביות מיוחדות בכרטיס', all: 'כל דף הפיצול' };

export async function register(ctx) {
  const { r, err, need, can, db, getDoc, listDocs, putDoc, once, newId, now } = ctx;
  const nonEmpty = (l) => (l || []).filter(x => x && (String(x.n || '').trim() || +x.a || +x.bal)).length;
  const splitOf = (id) => { const d = getDoc('accounts', String(id || '')); if (!d || d.deleted || d.data.kind !== 'split') throw err(404, 'הפיצול לא נמצא'); return d; };
  const spOf = (date) => { const s = getDoc('specials', 'sp-' + date); return s && !s.deleted ? s : null; };
  const tx = (f) => { db.exec('BEGIN IMMEDIATE'); try { const v = f(); db.exec('COMMIT'); return v; } catch (e) { try { db.exec('ROLLBACK'); } catch { /* */ } throw e; } };
  // עותק: שתי הרשימות כפי שהן שמורות עכשיו (הדפדפן שומר קודם את השינויים שבמסך)
  const snap = (user, d, scope, why) => {
    const s = spOf(d.data.date), id = 'ss-' + newId();
    putDoc('splitsnap', id, { splitId: d.id, date: d.data.date, title: d.data.title || '', scope, why, at: now(), by: user.name || '', accVersion: d.version,
      account: d.data, specials: s ? s.data : null, nRec: nonEmpty(d.data.records), nSp: s ? nonEmpty(s.data.rows) : 0 }, { user, action: why, note: `${d.data.date} · ${SCOPES[scope] || scope}` });
    return id;
  };
  const clearDaily = (user, d, action) => {
    const data = { ...d.data, records: [], xhide: [], updatedAt: now(), edits: (d.data.edits || 0) + 1 }; delete data.impFile; delete data.mgSame; delete data.mgDiff;
    return putDoc('accounts', d.id, data, { user, baseVersion: d.version, action });
  };
  const clearSpecial = (user, date, action) => { const s = spOf(date); if (!s) return null;
    return putDoc('specials', 'sp-' + date, { ...s.data, rows: [], file: '', cols: null, clearedAt: now(), clearedBy: user.name || '' }, { user, baseVersion: s.version, action }); };

  r.post('/api/split-clear', (req, res, { user, body }) => {
    need(can.finance(user), 'רק בעלים או מנהל יכולים לנקות דף פיצול');
    return once(body.opId, user, () => {
      const scope = String(body.scope || ''); if (!SCOPES[scope]) throw err(400, 'בחר מה לנקות');
      const d = splitOf(body.splitId);
      if (body.baseVersion != null && +body.baseVersion !== d.version) throw err(409, 'הפיצול עודכן בינתיים במקום אחר. רענן את הדף ונסה שוב — לא נוקה כלום.');
      return tx(() => {
        const snapId = snap(user, d, scope, 'עותק לפני ניקוי דף');
        const act = 'ניקוי דף — ' + SCOPES[scope];
        const acc = scope !== 'special' ? clearDaily(user, d, act) : d;
        if (scope !== 'daily') { clearSpecial(user, d.data.date, act); if (ctx.spSync) ctx.spSync(d.data.date, user); } // ״גבייה מיוחדת״ באיסוף היום מתעדכנת
        return { ok: true, snapId, version: acc.version };
      });
    });
  });
  r.get('/api/split-snaps', (req, res, { user, q }) => {
    need(can.finance(user));
    const id = q.get('splitId') || '';
    return listDocs('splitsnap').filter(x => !x.deleted && x.data.splitId === id).map(x => ({ id: x.id, at: x.data.at, by: x.data.by, scope: x.data.scope, scopeName: SCOPES[x.data.scope] || '', why: x.data.why, date: x.data.date, title: x.data.title, nRec: x.data.nRec, nSp: x.data.nSp }))
      .sort((a, b) => (b.at || 0) - (a.at || 0) || String(b.id).localeCompare(String(a.id)));
  });
  r.get('/api/split-snaps/:id', (req, res, { user, params }) => {
    need(can.finance(user));
    const s = getDoc('splitsnap', params.id); if (!s || s.deleted) throw err(404, 'העותק לא נמצא');
    return { id: s.id, ...s.data, scopeName: SCOPES[s.data.scope] || '' };
  });
  // שחזור: מחזיר לדף את הרשימות שנוקו באותו ניקוי (קודם נשמר עותק של המצב הנוכחי — אפשר לחזור גם מהשחזור)
  r.post('/api/split-snaps/:id/restore', (req, res, { user, params, body }) => {
    need(can.finance(user), 'רק בעלים או מנהל יכולים לשחזר');
    return once(body.opId, user, () => {
      const s = getDoc('splitsnap', params.id); if (!s || s.deleted) throw err(404, 'העותק לא נמצא');
      const S = s.data, d = splitOf(S.splitId), scope = SCOPES[S.scope] ? S.scope : 'all';
      if (body.baseVersion != null && +body.baseVersion !== d.version) throw err(409, 'הפיצול עודכן בינתיים במקום אחר. רענן את הדף ונסה שוב.');
      return tx(() => {
        const snapId = snap(user, d, scope, 'עותק לפני שחזור');
        let acc = d;
        if (scope !== 'special') {
          const data = { ...d.data, updatedAt: now(), edits: (d.data.edits || 0) + 1 };
          for (const k of ['records', 'xhide', 'impFile', 'mgSame', 'mgDiff']) { if (S.account && S.account[k] !== undefined) data[k] = S.account[k]; else delete data[k]; }
          acc = putDoc('accounts', d.id, data, { user, baseVersion: d.version, action: 'שחזור מעותק — ' + SCOPES[scope] });
        }
        if (scope !== 'daily') {
          if (S.specials) { const cur = spOf(d.data.date); putDoc('specials', 'sp-' + d.data.date, { ...S.specials, restoredAt: now() }, { user, baseVersion: cur ? cur.version : undefined, action: 'שחזור מעותק — ' + SCOPES.special }); }
          else clearSpecial(user, d.data.date, 'שחזור מעותק — ' + SCOPES.special);
          if (ctx.spSync) ctx.spSync(d.data.date, user);
        }
        return { ok: true, snapId, version: acc.version };
      });
    });
  });
}
