// What fits is worth 20 each: work, distance, pay, shift and the first day
const NEED = { 'Delivery Boy': { lo: 15, hi: 20, works: ['Delivery', 'Courier', 'Driver'], km: 5, from: 4, want: 'Delivery', img: 'assets/work/delivery-rider.jpg', need: '2 needed' }, 'Stock Helper': { lo: 13, hi: 15, works: ['Store work', 'Packing', 'Loader'], km: 5, from: 4, want: 'Store work', img: 'assets/work/stock-helper.jpg', need: '1 needed' } };
const ART = { Delivery: 'assets/dots/scooter.webp', Courier: 'assets/dots/scooter.webp', Driver: 'assets/dots/car.webp', 'Store work': 'assets/dots/box.webp', Packing: 'assets/dots/box.webp', Loader: 'assets/dots/box.webp' };
const fits = (p, j) => [j.works.includes(p.work), p.km <= j.km, Number(p.pay.replace(/[^0-9]/g, '')) / 1000 <= j.hi, (p.shift || 'Day') !== 'Night', (p.start || 4) <= j.from];
const FIRST = { name: 'Sanketh', age: 23, work: 'Delivery', years: 1, km: 2, pay: '₹15,000', langs: ['Kannada', 'Hindi', 'English'], job: 'Delivery Boy' };
const LETTER = { Kannada: 'ಕ', Hindi: 'अ', English: 'A', Telugu: 'అ', Tamil: 'அ', Malayalam: 'അ', Urdu: 'ا' };
const rs = (n) => '₹' + n + ',000';
const PHOTO = ['Sanketh', 'Ramesh', 'Imran', 'Lakshmi', 'Kiran', 'Meena', 'Arjun', 'Naveen', 'Asha', 'Deepa', 'Ravi']; // added a photo. Before payment the app gets only the blurred copy
const hidden = (n) => 'assets/face/' + n.toLowerCase() + '-hidden.webp';
class Component extends DCLogic {
  renderVals() {
    const q = this.props, p = q.person || FIRST, self = !!q.self, fn = !!q.onBack, j = NEED[p.job] || NEED['Delivery Boy'], ok = self ? [true, true, true, true, true] : fits(p, j), n = ok.filter(Boolean).length;
    const years = p.years ? p.years + (p.years === 1 ? ' year' : ' years')  : 'No experience', start = p.start || 4, shift = p.shift || 'Day', went = p.years ? p.years + 1 : 0;
    const pic = !self && PHOTO.includes(p.name);
    const r = (i, need, has) => ({ need, has, ok: ok[i], bad: !ok[i], cls: 'row41' + (ok[i] ? '' : ' no41') + (self ? ' self41' : '') });
    const o = {
      fn, link: !fn, self, forBiz: !self, onBack: q.onBack, onNo: q.onNo, onNext: q.onNext, hasNext: !!q.onNext, noNext: !q.onNext, topline: self ? 'As a business sees you' : 'For ' + (p.job || 'Delivery Boy') + (q.onNext && q.place ? ', ' + q.place : ''),
      pic, nopic: !pic, face: hidden(p.name), heroCls: 'blue hero41' + (pic ? ' pic46' : ''), lockCls: pic ? '' : 'two46', name: p.name, head: p.name + ', ' + p.age, art: ART[p.work] || ART.Delivery, workText: p.work + (p.work.endsWith('work') ? '' : ' work'), yearsText: years, fit: n * 20 + '% match', matchText: self ? 'when the job fits you' : n === 5 ? 'Everything fits' : n + ' of 5 things fit',
      chkTitle: self ? 'Laboura checks these' : 'Laboura checked ' + p.name,
      cmpTitle: self ? 'What they see first' : 'You need, and what ' + p.name + ' has',
      r0: r(0, self ? p.work : j.want, p.work + ', ' + years.toLowerCase()), r1: r(1, 'Within ' + j.km + ' km', p.km + ' km, ' + p.km * 5 + ' min'), r2: r(2, rs(j.lo) + ' – ' + rs(j.hi), 'Wants ' + p.pay), r3: r(3, 'Day shift', shift === 'Any' ? 'Any shift' : shift + ' shift'), r4: r(4, '4 Jan', start <= 4 ? 'Can start 4 Jan' : 'From ' + start + ' Jan'),
      came: went ? went + ' of ' + went : 'First', cameText: went ? 'interviews, came to all' : 'interview with Laboura', reply: '1 hour', hits: '0',
      langs: p.langs.map((x) => ({ n: x, a: LETTER[x] || x[0] })),
      waiting: !!p.waiting && !self, ask: !p.waiting && !self, linkNo: !fn, fnNo: fn && !self, yes: p.invite ? 'Invite for interview' : 'Call for interview'
    };
    ok.forEach((x, i) => { o['s' + i] = x ? 'on' : ''; });
    return o;
  }
}
