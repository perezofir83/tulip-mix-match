import { waLink, mailLink } from './contact.js';
// One request message, shared by every WhatsApp and email button on the page. Nothing is sent from here: the visitor sends it.
let gift = ''; // the occasion that the visitor clicked
const $ = (id) => document.getElementById(id);
function links() {
  const m = $('fmsg').value;
  document.querySelectorAll('.wa').forEach((a) => { a.href = waLink(m); a.target = '_blank'; a.rel = 'noopener'; });
  document.querySelectorAll('.mailto').forEach((a) => { a.href = mailLink(m); });
}
function write() {
  const box = $('fbox').value, qty = $('fqty').value, when = $('fwhen').value.trim();
  $('fmsg').value = ['שלום, אנחנו רוצים הצעה למארזי שי לעסק.', gift && `המתנה: ${gift}`, box && `מארז: ${box}`, qty && `כמות: ${qty}`, when && `למתי: ${when}`].filter(Boolean).join('\n') + '\nשם וחברה: ';
  links();
}
['fbox', 'fqty', 'fwhen'].forEach((id) => $(id).addEventListener('input', write));
$('fmsg').addEventListener('input', links);
document.querySelectorAll('[data-box]').forEach((a) => a.addEventListener('click', () => { $('fbox').value = a.dataset.box; write(); }));
document.querySelectorAll('[data-gift]').forEach((a) => a.addEventListener('click', () => { gift = a.dataset.gift; write(); }));
write();
// The bottom bar steps aside when the full request form is on screen.
new IntersectionObserver(([e]) => document.querySelector('.dock').classList.toggle('off', e.isIntersecting), { rootMargin: '0px 0px -35% 0px' }).observe($('ask'));
$('allBoxes').addEventListener('click', (e) => {
  const more = [...document.querySelectorAll('.card[hidden]')];
  more.forEach((c) => { c.hidden = false; });
  e.target.hidden = true;
  more[0].querySelector('a').focus({ preventScroll: true });
});
// Budget and quantity go to the builder, which opens on an empty box.
$('goBuild').addEventListener('submit', (e) => {
  e.preventDefault();
  const d = new FormData(e.target);
  location.href = `build.html#own=1&budget=${Number(d.get('budget'))}&qty=${Number(d.get('qty'))}`;
});
// Questions: always open on a computer, folded on a phone.
const phone = matchMedia('(max-width:820px)');
function fold() {
  document.querySelectorAll('#questions details').forEach((d) => { d.open = !phone.matches; d.firstElementChild.tabIndex = phone.matches ? 0 : -1; });
}
document.querySelectorAll('#questions summary').forEach((s) => s.addEventListener('click', (e) => { if (!phone.matches) e.preventDefault(); }));
phone.addEventListener('change', fold);
fold();
