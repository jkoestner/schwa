"""Builds app/src/main/assets/dict/*.txt from Open English WordNet.

    python tools/build_dictionary.py path/to/english-wordnet-2024.zip

Get the zip from https://en-word.net/static/english-wordnet-2024.zip
Each line is: key TAB headword TAB sense TAB sense...   (a sense is pos US definition US example US example...)
or, for an irregular form:  key TAB >base form
"""
import re, sys, zipfile
from collections import defaultdict
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / 'app/src/main/assets/dict'
POS = [('noun', 'n'), ('verb', 'v'), ('adj', 'a'), ('adv', 'r')]
US = '\x1f'
END = r"(?:e|es|s|ed|d|ing|er|r|est|st|ly|y|ies|ied|ier|iest|ily|'s)?"


def uses(sentence, word, forms):
    """True when the sentence really contains the word, not just a synonym of it."""
    stem = re.sub(r'[ey]$', '', word) if len(word) > 3 else word
    pats = [re.escape(stem) + re.escape(stem[-1]) + '?' + END] + [re.escape(f) for f in forms]
    if ' ' in word:  # phrasal verbs change in the first word: "ran into"
        first, rest = word.split(' ', 1)
        pats.append(re.escape(first[:3]) + r'\w*\s(?:\w+\s){0,3}?' + re.escape(rest))
    return re.search(r'(?<!\w)(?:' + '|'.join(pats) + r')(?!\w)', sentence, re.I) is not None


def main(path):
    z = zipfile.ZipFile(path)
    root = next(n for n in z.namelist() if n.endswith('data.noun'))[:-len('data.noun')]
    entries, display, irregular, forms = defaultdict(list), {}, {}, defaultdict(set)
    for pos, _ in POS:
        for line in z.read(root + pos + '.exc').decode().splitlines():
            form, *bases = line.replace('_', ' ').split(' ') if line.count(' ') == 1 else line.split(' ')
            if bases:
                irregular.setdefault(form.replace('_', ' ').lower(), bases[0].replace('_', ' ').lower())
                forms[bases[0].replace('_', ' ').lower()].add(form.replace('_', ' '))
    for pos, code in POS:
        data = z.read(root + 'data.' + pos)
        for line in z.read(root + 'index.' + pos).decode().splitlines():
            if line.startswith(' '):
                continue
            f = line.split()
            key = f[0].replace('_', ' ').lower()
            for off in f[-int(f[2]):]:
                raw = data[int(off):data.index(b'\n', int(off))].decode()
                assert raw.startswith(off), (key, off)
                head, gloss = raw.split(' | ', 1)
                h = head.split()
                names = [re.sub(r'\(\w+\)$', '', h[4 + 2 * i]).replace('_', ' ') for i in range(int(h[3], 16))]
                name = next((n for n in names if n.lower() == key), key)
                if key not in display or name == key:
                    display[key] = name
                gloss = re.sub(r'[\t\x1f\n]', ' ', gloss).strip()
                cut = re.search(r';\s*"', gloss)
                definition = (gloss[:cut.start()] if cut else gloss).strip(' ;')
                examples = [e.strip() for e in re.findall(r'"([^"]+)"', gloss[cut.start():])] if cut else []
                if definition:
                    entries[key].append(US.join([code, definition] + [e for e in examples if uses(e, key, forms[key])][:3]))
    lines = {k: k + '\t' + display[k] + '\t' + '\t'.join(v) for k, v in entries.items()}
    for form, base in irregular.items():
        if form not in lines and base in lines:
            lines[form] = form + '\t>' + base
    shards = defaultdict(list)
    for k in sorted(lines):
        shards[k[0] if 'a' <= k[0] <= 'z' else '0'].append(lines[k])
    OUT.mkdir(parents=True, exist_ok=True)
    for name, rows in shards.items():
        (OUT / (name + '.txt')).write_text('\n' + '\n'.join(rows) + '\n', encoding='utf-8', newline='\n')
    print(len(entries), 'headwords,', sum(US in s.split(US, 1)[1] for v in entries.values() for s in v), 'senses with an example')


main(sys.argv[1])
