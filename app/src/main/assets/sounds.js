'use strict';
// symbol: [kind, how to make it, example words with the sound in brackets]
// kind: v = vowel, d = two-part vowel, c = consonant
const SOUNDS = {
  'i': ['v', 'Smile a little and keep the tongue high and forward. It is long and tense.', 's[ee]', 'm[ea]t', 'happ[y]'],
  'ɪ': ['v', 'Like the vowel in “see”, but shorter and more relaxed.', 's[i]t', 'g[y]m', 'b[u]sy'],
  'ɛ': ['v', 'Mouth half open, tongue forward.', 'b[e]d', 'h[ea]d', 's[ai]d'],
  'æ': ['v', 'Drop the jaw and spread the lips.', 'c[a]t', 'h[a]nd', 'pl[ai]d'],
  'ɑ': ['v', 'Open the mouth wide with the tongue low and back.', 'f[a]ther', 'h[o]t', 'c[a]lm'],
  'ɔ': ['v', 'Round the lips slightly with the tongue low and back. Many Americans say it like ɑ.', 'l[aw]', 'th[ou]ght', '[a]ll'],
  'ʊ': ['v', 'Short and relaxed, with lips lightly rounded.', 'b[oo]k', 'p[u]t', 'c[ou]ld'],
  'u': ['v', 'Round the lips tightly with the tongue high and back.', 'f[oo]d', 'bl[ue]', 'thr[ough]'],
  'ʌ': ['v', 'A short, relaxed “uh” in a stressed syllable.', 'c[u]p', 'l[o]ve', 'bl[oo]d'],
  'ə': ['v', 'Schwa: a weak “uh” in an unstressed syllable. It is the most common vowel in English.', '[a]bout', 'sof[a]', 'pr[o]tect'],
  'ɝ': ['v', 'A stressed “er”. Pull the tongue back and hold the r.', 'b[ir]d', 'n[ur]se', 'w[or]d'],
  'ɚ': ['v', 'A weak “er” in an unstressed syllable.', 'butt[er]', 'doct[or]', 'sug[ar]'],
  'eɪ': ['d', 'Start near “bed” and glide up towards “sit”.', 'd[ay]', 'r[ai]n', 'gr[ea]t'],
  'aɪ': ['d', 'Start with an open “ah” and glide up towards “sit”.', 'm[y]', 't[i]me', 'h[igh]'],
  'ɔɪ': ['d', 'Start with rounded lips and glide up towards “sit”.', 'b[oy]', 'c[oi]n', 'ch[oi]ce'],
  'aʊ': ['d', 'Start with an open “ah” and round the lips.', 'n[ow]', 'h[ou]se', 'cr[ow]d'],
  'oʊ': ['d', 'Start with lips rounded, then round them more.', 'g[o]', 'b[oa]t', 'sn[ow]'],
  'p': ['c', 'Close the lips and release a puff of air. No voice.', '[p]en', 'ha[pp]y', 'sto[p]'],
  'b': ['c', 'Like p, with the voice on.', '[b]ook', 'ru[bb]er', 'jo[b]'],
  't': ['c', 'Tongue tip behind the top teeth, then release. No voice.', '[t]ea', 'be[t]', 'stopp[ed]'],
  'd': ['c', 'Like t, with the voice on.', '[d]og', 'la[dd]er', 're[d]'],
  'k': ['c', 'Back of the tongue against the soft palate, then release. No voice.', '[c]at', 's[ch]ool', 'ba[ck]'],
  'ɡ': ['c', 'Like k, with the voice on.', '[g]o', 'bi[gg]er', 'le[g]'],
  'tʃ': ['c', 'Start with t and release into “sh”.', '[ch]air', 'na[t]ure', 'wa[tch]'],
  'dʒ': ['c', 'Like the sound in “chair”, with the voice on.', '[j]ob', '[g]iant', 'bri[dge]'],
  'f': ['c', 'Top teeth on the bottom lip and blow. No voice.', '[f]ish', '[ph]one', 'lau[gh]'],
  'v': ['c', 'Like f, with the voice on.', '[v]ery', 'ha[v]e', 'o[f]'],
  'θ': ['c', 'Tongue tip lightly between the teeth and blow. No voice.', '[th]ink', 'heal[th]y', 'ba[th]'],
  'ð': ['c', 'Same place as in “think”, with the voice on.', '[th]is', 'mo[th]er', 'brea[the]'],
  's': ['c', 'A hiss with the tongue close to the gum ridge. No voice.', '[s]un', '[c]ity', 'mi[ss]'],
  'z': ['c', 'Like s, with the voice on.', '[z]oo', 'ro[s]e', 'dog[s]'],
  'ʃ': ['c', 'Lips slightly rounded, tongue a little further back than for s.', '[sh]oe', 'na[ti]on', 'ma[ch]ine'],
  'ʒ': ['c', 'Like the sound in “shoe”, with the voice on.', 'vi[si]on', 'mea[s]ure', 'bei[ge]'],
  'h': ['c', 'Just breathe out.', '[h]at', 'be[h]ind', '[wh]o'],
  'm': ['c', 'Lips closed, air through the nose.', '[m]an', 'su[mm]er', 'ti[me]'],
  'n': ['c', 'Tongue behind the top teeth, air through the nose.', '[n]o', 'di[nn]er', '[kn]ow'],
  'ŋ': ['c', 'Back of the tongue raised, air through the nose.', 'si[ng]', 'thi[n]k', 'lo[ng]'],
  'l': ['c', 'Tongue tip behind the top teeth, air around the sides.', '[l]eg', 'he[ll]o', 'ba[ll]'],
  'ɹ': ['c', 'Curl or bunch the tongue without touching the roof of the mouth.', '[r]ed', 'so[rr]y', '[wr]ite'],
  'w': ['c', 'Round the lips tightly, then open them.', '[w]et', 'q[u]ick', '[o]ne'],
  'j': ['c', 'The y sound: tongue high, then glide away.', '[y]es', 'on[i]on', 'm[u]sic'],
};
const MARKS = {
  'ˈ': ['Main stress', 'The syllable after this mark is said louder, longer and a little higher.'],
  'ˌ': ['Second stress', 'The syllable after this mark gets some stress, but less than the main one.'],
};
const ARPA = {AA:'ɑ',AE:'æ',AH:'ʌ',AO:'ɔ',AW:'aʊ',AY:'aɪ',EH:'ɛ',ER:'ɝ',EY:'eɪ',IH:'ɪ',IY:'i',OW:'oʊ',OY:'ɔɪ',UH:'ʊ',UW:'u',
  B:'b',CH:'tʃ',D:'d',DH:'ð',F:'f',G:'ɡ',HH:'h',JH:'dʒ',K:'k',L:'l',M:'m',N:'n',NG:'ŋ',P:'p',R:'ɹ',S:'s',SH:'ʃ',T:'t',TH:'θ',V:'v',W:'w',Y:'j',Z:'z',ZH:'ʒ'};
// Consonant groups that can begin an English syllable, used to place the stress mark.
const ONSETS = new Set(('P R,P L,P Y,B R,B L,B Y,T R,T W,D R,D W,K R,K L,K W,K Y,G R,G L,G W,F R,F L,F Y,TH R,TH W,SH R,V Y,HH Y,M Y,S P,S T,S K,S M,S N,S L,S W,S F,' +
  'S P R,S P L,S P Y,S T R,S K R,S K W,S K Y').split(','));

/** "IH0 F EH1 M ER0 AH0 L" → "ɪ.ˈfɛ.mɚ.əl" */
function arpaToIpa(arpa) {
  const p = arpa.trim().split(/\s+/), vowels = [];
  p.forEach((x, i) => { if (/\d$/.test(x)) vowels.push(i); });
  const starts = vowels.map((v, n) => {
    if (!n) return 0;
    let s = v, from = vowels[n - 1] + 1;
    if (v > from && p[v - 1] !== 'NG') s = v - 1;
    while (s > from && s < v && ONSETS.has(p.slice(s - 1, v).join(' '))) s--;
    return s;
  });
  let out = '';
  p.forEach((x, i) => {
    const n = starts.indexOf(i);
    if (n >= 0) {
      const stress = p[vowels[n]].slice(-1), mark = vowels.length < 2 ? '' : stress === '1' ? 'ˈ' : stress === '2' ? 'ˌ' : '';
      out += mark || (n ? '.' : '');
    }
    out += x === 'AH0' ? 'ə' : x === 'ER0' ? 'ɚ' : ARPA[x.replace(/\d$/, '')] || '';
  });
  return out;
}

/** Splits any IPA text into the symbols this app can explain. */
function ipaParts(ipa) {
  const s = ipa.normalize('NFC').replace(/[\/\[\]()\s]/g, '').replace(/g/g, 'ɡ').replace(/r/g, 'ɹ').replace(/ʧ/g, 'tʃ').replace(/ʤ/g, 'dʒ').replace(/[\u0361\u035c]/g, '');
  const out = [];
  for (let i = 0; i < s.length;) {
    const two = s.slice(i, i + 2), t = SOUNDS[two] ? two : String.fromCodePoint(s.codePointAt(i));
    out.push(t);
    i += t.length;
  }
  return out;
}
if (typeof module !== 'undefined') module.exports = {SOUNDS, arpaToIpa, ipaParts};
