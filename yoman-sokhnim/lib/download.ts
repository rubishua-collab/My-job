/** הורדת קבצים והדפסה ל-PDF מתוך הדפדפן. */
export function downloadText(name: string, text: string, type: string) {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/** מדפיס טקסט בלבד (בחלון ההדפסה בוחרים "שמור כ-PDF"). */
export function printText(text: string) {
  const box = document.createElement('div');
  box.id = 'printbox';
  const pre = document.createElement('pre');
  pre.className = 'reporttext';
  pre.dir = 'rtl';
  pre.textContent = text;
  box.appendChild(pre);
  document.body.appendChild(box);
  document.body.classList.add('printing');
  const done = () => {
    document.body.classList.remove('printing');
    box.remove();
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  setTimeout(() => {
    window.print();
    setTimeout(done, 1000);
  }, 50);
}

export const safeFileName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 60);
