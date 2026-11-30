// Bible reference parsing: "Deut 2:15-27", "Jn 3 16", "ps23", "1 Cor 13:4-7", "John 3:16-4:2".
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BPBibleRef = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // [name, USFM code, aliases...]
  const BOOKS = [
    ['Genesis', 'GEN', 'gen', 'ge', 'gn'], ['Exodus', 'EXO', 'exo', 'ex', 'exod'], ['Leviticus', 'LEV', 'lev', 'le', 'lv'], ['Numbers', 'NUM', 'num', 'nu', 'nm', 'nb'],
    ['Deuteronomy', 'DEU', 'deut', 'de', 'dt', 'deu'], ['Joshua', 'JOS', 'josh', 'jos', 'jsh'], ['Judges', 'JDG', 'judg', 'jdg', 'jg', 'jdgs'], ['Ruth', 'RUT', 'ruth', 'rth', 'ru'],
    ['1 Samuel', '1SA', '1sam', '1sa', '1s', '1sm'], ['2 Samuel', '2SA', '2sam', '2sa', '2s', '2sm'], ['1 Kings', '1KI', '1kgs', '1ki', '1k', '1kin'], ['2 Kings', '2KI', '2kgs', '2ki', '2k', '2kin'],
    ['1 Chronicles', '1CH', '1chr', '1ch', '1chron'], ['2 Chronicles', '2CH', '2chr', '2ch', '2chron'], ['Ezra', 'EZR', 'ezra', 'ezr'], ['Nehemiah', 'NEH', 'neh', 'ne'],
    ['Esther', 'EST', 'esth', 'est', 'es'], ['Job', 'JOB', 'job', 'jb'], ['Psalms', 'PSA', 'ps', 'psa', 'psalm', 'pss', 'psm'], ['Proverbs', 'PRO', 'prov', 'pro', 'pr', 'prv'],
    ['Ecclesiastes', 'ECC', 'eccl', 'ecc', 'ec', 'qoh'], ['Song of Songs', 'SNG', 'song', 'sos', 'so', 'songofsolomon', 'canticles', 'sng'], ['Isaiah', 'ISA', 'isa', 'is'], ['Jeremiah', 'JER', 'jer', 'je', 'jr'],
    ['Lamentations', 'LAM', 'lam', 'la'], ['Ezekiel', 'EZK', 'ezek', 'eze', 'ezk'], ['Daniel', 'DAN', 'dan', 'da', 'dn'], ['Hosea', 'HOS', 'hos', 'ho'],
    ['Joel', 'JOL', 'joel', 'jl'], ['Amos', 'AMO', 'amos', 'am'], ['Obadiah', 'OBA', 'obad', 'ob'], ['Jonah', 'JON', 'jonah', 'jnh', 'jon'],
    ['Micah', 'MIC', 'mic', 'mc'], ['Nahum', 'NAM', 'nah', 'na'], ['Habakkuk', 'HAB', 'hab', 'hb'], ['Zephaniah', 'ZEP', 'zeph', 'zep', 'zp'],
    ['Haggai', 'HAG', 'hag', 'hg'], ['Zechariah', 'ZEC', 'zech', 'zec', 'zc'], ['Malachi', 'MAL', 'mal', 'ml'],
    ['Matthew', 'MAT', 'matt', 'mt', 'mat'], ['Mark', 'MRK', 'mark', 'mk', 'mrk', 'mr'], ['Luke', 'LUK', 'luke', 'lk', 'luk'], ['John', 'JHN', 'john', 'jn', 'jhn', 'joh'],
    ['Acts', 'ACT', 'acts', 'ac', 'act'], ['Romans', 'ROM', 'rom', 'ro', 'rm'], ['1 Corinthians', '1CO', '1cor', '1co'], ['2 Corinthians', '2CO', '2cor', '2co'],
    ['Galatians', 'GAL', 'gal', 'ga'], ['Ephesians', 'EPH', 'eph', 'ephes'], ['Philippians', 'PHP', 'phil', 'php', 'pp'], ['Colossians', 'COL', 'col', 'co'],
    ['1 Thessalonians', '1TH', '1thess', '1th', '1thes'], ['2 Thessalonians', '2TH', '2thess', '2th', '2thes'], ['1 Timothy', '1TI', '1tim', '1ti', '1tm'], ['2 Timothy', '2TI', '2tim', '2ti', '2tm'],
    ['Titus', 'TIT', 'titus', 'tit', 'ti'], ['Philemon', 'PHM', 'philem', 'phm', 'phlm'], ['Hebrews', 'HEB', 'heb', 'he'], ['James', 'JAS', 'jas', 'jm', 'jam'],
    ['1 Peter', '1PE', '1pet', '1pe', '1pt', '1p'], ['2 Peter', '2PE', '2pet', '2pe', '2pt', '2p'], ['1 John', '1JN', '1john', '1jn', '1jo', '1j'], ['2 John', '2JN', '2john', '2jn', '2jo', '2j'],
    ['3 John', '3JN', '3john', '3jn', '3jo', '3j'], ['Jude', 'JUD', 'jude', 'jud', 'jd'], ['Revelation', 'REV', 'rev', 're', 'rv', 'revelations', 'apocalypse']
  ];
  const norm = s => s.toLowerCase().replace(/^(i{1,3})\s+/, (m, r) => r.length + '').replace(/^(first|second|third)\s+/, (m, w) => ({ first: '1', second: '2', third: '3' })[w]).replace(/[\s.]/g, '');

  function findBook(raw) {
    const n = norm(raw);
    if (!n) return -1;
    for (let i = 0; i < BOOKS.length; i++) {
      const b = BOOKS[i];
      if (norm(b[0]) === n || b.slice(2).includes(n)) return i;
    }
    // Unique-enough prefix match on full name (e.g. "deuter", "philipp").
    for (let i = 0; i < BOOKS.length; i++) if (n.length >= 3 && norm(BOOKS[i][0]).startsWith(n)) return i;
    return -1;
  }

  function parse(input) {
    const s = String(input || '').trim();
    const m = s.match(/^((?:[1-3]|i{1,3}|first|second|third)?\s*[a-z][a-z .]*?)\s*(\d+)(?:\s*[:. ]\s*(\d+))?(?:\s*[-–—]\s*(\d+)(?:\s*[:.]\s*(\d+))?)?\s*$/i);
    if (!m) return null;
    const book = findBook(m[1]);
    if (book < 0) return null;
    const chapter = +m[2];
    let verse = m[3] ? +m[3] : null, endChapter = chapter, endVerse = verse;
    if (m[4]) {
      if (m[5]) { endChapter = +m[4]; endVerse = +m[5]; }
      else if (verse) endVerse = +m[4];
      else { endChapter = +m[4]; }
    }
    if (endChapter < chapter || (endChapter === chapter && verse && endVerse < verse)) return null;
    return { book, bookName: BOOKS[book][0], code: BOOKS[book][1], chapter, verse, endChapter, endVerse };
  }

  function label(ref) {
    if (!ref) return '';
    let s = ref.bookName + ' ' + ref.chapter;
    if (ref.verse) s += ':' + ref.verse;
    if (ref.endChapter !== ref.chapter) s += '–' + ref.endChapter + (ref.endVerse ? ':' + ref.endVerse : '');
    else if (ref.endVerse && ref.endVerse !== ref.verse) s += '–' + ref.endVerse;
    return s;
  }

  return { BOOKS, parse, label, findBook };
});
