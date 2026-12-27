'use strict';
// What the shell's call card (#keo-cxcall) shows and how it is laid out, read from the real page by measuring what is drawn. Used by the call tests (keo-cxcall-wire-test.js,
// keo-cxcall-ui-test.js). It only READS the page: it changes nothing, asks nothing and presses nothing.
//
// A name that is cut with an ellipsis on purpose (the title, the activity and the where line) is reported in `cut`, not in `over`; every other piece of text must fit its own box
// (`over`), and every drawn piece must lie inside the card's box (`outside`). `order` says the card's parts run top to bottom as designed: header, chips, who is there, the
// consent sentence, the buttons.

function read() {
  const e = document.querySelector('#keo-cxcall');
  if (!e || e.hidden) return null;
  const shown = (n) => !!n && getComputedStyle(n).display !== 'none' && n.getClientRects().length > 0;
  const text = (sel) => { const n = e.querySelector(sel); return n && shown(n) ? n.textContent : null; };
  const box = e.getBoundingClientRect();
  const over = [], cut = [], outside = [];
  const fit = (sel, list) => e.querySelectorAll(sel).forEach((n) => { if (shown(n) && n.scrollWidth > n.clientWidth + 1) list.push(n.className + ' ' + n.scrollWidth + '>' + n.clientWidth); });
  fit('.who, .sub, .empty, .fail, .chip, .status .text, button, .person', over);
  fit('.title, .activity, .where', cut);
  e.querySelectorAll('*').forEach((n) => {
    if (!shown(n)) return;
    const b = n.getBoundingClientRect();
    if (b.width && (b.right > box.right + 0.5 || b.left < box.left - 0.5)) outside.push((n.className && n.className.baseVal !== undefined ? n.className.baseVal : n.className) + ' ' + Math.round(b.left) + '..' + Math.round(b.right) + ' vs ' + Math.round(box.left) + '..' + Math.round(box.right));
  });
  const top = (sel) => { const n = e.querySelector(sel); return n && shown(n) ? n.getBoundingClientRect() : null; };
  const parts = ['.top', '.chips', '.there', '.status', '.btns'].map(top).filter(Boolean);
  let order = true;
  for (let i = 1; i < parts.length; i++) if (parts[i].top < parts[i - 1].bottom - 1) order = false;
  const imgs = [...e.querySelectorAll('.there .stack img')];
  return {
    title: text('.title'), address: e.querySelector('.title').title, activity: text('.activity'), where: text('.where'),
    chips: [...e.querySelectorAll('.chips .chip')].filter(shown).map((c) => ({ text: c.textContent, warn: c.classList.contains('warn') })),
    thereShown: shown(e.querySelector('.there')), label: text('.there .sec'), liveOff: !!e.querySelector('.there .live.off'),
    who: text('.who'), sub: text('.sub'), empty: text('.empty'), fail: text('.fail'),
    pics: imgs.length, picsOk: imgs.length > 0 && imgs.every((i) => i.complete && i.naturalWidth > 0 && /^data:image\//.test(i.src)), more: text('.more'),
    consent: text('.status .text'), buttons: [...e.querySelectorAll('.btns button')].map((b) => b.textContent),
    order, over, cut, outside,
    box: { x: Math.round(box.left), y: Math.round(box.top), w: Math.round(box.width), h: Math.round(box.height) },
    inScreen: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight
  };
}

module.exports = { read, snapshot: (page) => page.evaluate(read) };
