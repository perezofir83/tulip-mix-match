# Every path ends in one place: a ready message to the sales team by WhatsApp or email (Ofir, 22 Dec 2026).
# Builds the home page, index.html (sketch A, "photo of the people", 28 Dec 2026). All text is in the HTML, so an AI agent can read it.
# Run: python3 tools/build_home.py
# Facts come from Elinor's answers (17, 22 and 24 Dec 2026). An open point says that Tulip answers it in the offer. Never invent a fact here.
import json, pathlib
HERE = pathlib.Path(__file__).parent
cat = json.load(open(HERE / '../data/catalog.json'))
by = {x['id']: x for x in cat}
pk = [x for x in cat if x['kind'] == 'package' and not x.get('paused')]
def contents(p):
    seen = []
    for i in p['items']:
        if i not in seen: seen.append(i)
    return ', '.join((f"{p['items'].count(i)} × " if p['items'].count(i) > 1 else '') + by[i]['name'] for i in seen)
QA = [
 ('מה יש במארז, ומה אפשר לשנות?', 'יין, שמן זית, שוקולד, תבלינים ומוצרים נוספים. אפשר לשנות כל מארז.', '13_all_you_need'),
 ('כמה זה עולה?', 'המחיר תלוי במארז, בכמות ובהתאמות. שלחו בקשה, ואדם מטוליפ יחזור עם הצעה מדויקת.', '03_the_classic'),
 ('מה המינימום להזמנה?', '20 מארזים.', '05_holiday_goodies'),
 ('זה כשר לפסח?', 'כן. כל המוצרים במארזי פסח כשרים לפסח.', '07_northern_flavors'),
 ('לאן שולחים?', 'לרוב הארץ. אפשר גם לאסוף מהיקב בכפר תקווה. אפשר גם לשלוח לבית של כל עובד. מחיר המשלוח כתוב בהצעה.', '01_festive_mood'),
 ('תוך כמה זמן זה מגיע?', 'בדרך כלל סביב 5 ימי עסקים, בתיאום איתכם. לפסח אפשר להזמין משלוח עד 15.4.2027.', '09_gin_time'),
 ('אפשר להוסיף לוגו וברכה?', 'כן. לוגו על המארז הוא בתוספת תשלום. תווית אישית על הבקבוק אפשרית בדרך כלל מ־50 בקבוקים, ולוקחת בין כמה ימים לכמה שבועות. המחיר של כרטיס ברכה תלוי בהדפסה ובעיצוב.', '12_sip_of_serenity'),
 ('איך משלמים?', 'בכרטיס אשראי או בהעברה בנקאית. חשבונית מס מגיעה ביום האספקה.', '17_power_couple'),
 ('מה קורה אחרי ששולחים בקשה?', 'אדם מטוליפ חוזר אליכם עם הצעה, בדרך כלל תוך כמה שעות בשעות העבודה.', '02_one_for_luck'),
 ('מי זו טוליפ?', 'יקב בכפר תקווה, ליד קריית טבעון. כפר תקווה הוא כפר לאנשים עם צרכים מיוחדים, וחברי הכפר עובדים ביקב.', '08_hamaraz_hachevrati'),
]
img = lambda n: f'img/pkg/{n}.jpg'
HEAD = '''<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="#0c0b0b"><title>{t}</title><meta name="description" content="מארזי שי לעסקים מיקב טוליפ: יין, שמן זית, שוקולד ותבלינים. מ־20 מארזים. בוחרים מארז מוכן או בונים לבד, ושולחים בקשה בוואטסאפ או במייל.">
<script>if (/[#&](box|pkg)=/.test(location.hash)) location.replace('build.html' + location.hash); // a link from an AI agent goes to the builder</script>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Besley:wght@400..700&family=Noto+Sans+Hebrew:wdth,wght@62.5..100,300..800&display=swap" rel="stylesheet"><link rel="stylesheet" href="css/home.css"></head><body class="{c}">
<header><a href="#top"><img src="img/logo.webp" alt="יקב טוליפ"></a><nav><a href="#occasions">למי המתנה</a><a href="#boxes">מארזים</a><a href="#build">לבנות מארז</a><a href="#questions">שאלות</a></nav><a class="tel" href="tel:049830573" dir="ltr">04-9830573</a><a class="btn line mailto" href="mailto:tulip@tulip-winery.co.il">במייל</a><a class="btn wa" href="https://wa.me/972559278316">בקשה בוואטסאפ</a></header><main id="top">'''
OPTS = ''.join(f'<option>{p["name"]}</option>' for p in pk)
FOOT = '''<section class="ask" id="ask"><div><h2>שולחים בקשה, ומקבלים הצעה מאדם</h2><p>בוחרים מה שכבר ידוע. ההודעה נכתבת לבד, ואפשר לשנות אותה.</p>
<label>איזה מארז<select id="fbox"><option value="">עוד לא החלטנו</option>''' + OPTS + '''</select></label><div class="pair"><label>כמה מארזים<input id="fqty" type="number" min="20" inputmode="numeric" placeholder="20 ומעלה"></label><label>למתי<input id="fwhen" placeholder="למשל: שבוע לפני פסח"></label></div></div>
<div><label>ההודעה שלכם<textarea id="fmsg" rows="7"></textarea></label><div class="row"><a class="btn wa" href="https://wa.me/972559278316">לשלוח בוואטסאפ</a><a class="btn line mailto" href="mailto:tulip@tulip-winery.co.il">לשלוח במייל</a></div><p class="small">או בטלפון: <a href="tel:049830573" dir="ltr">04-9830573</a></p></div></section></main>
<footer><p>יקב טוליפ, כפר תקווה</p><p>אזהרה: צריכה מופרזת של אלכוהול מסכנת חיים ומזיקה לבריאות.</p></footer>
<div class="dock"><a class="btn wa" href="https://wa.me/972559278316">בקשה בוואטסאפ</a><a class="btn line mailto" href="mailto:tulip@tulip-winery.co.il">במייל</a></div><script type="module" src="js/ask.js"></script></body></html>'''
BUILD = '''<section class="build" id="build"><div><h2>לבנות מארז לבד</h2><p>כתבו תקציב וכמות. תראו מארזים מתאימים, ותוכלו להחליף בהם כל מוצר.</p>
<form id="goBuild" action="build.html"><div class="pair even"><label>תקציב למארז, ₪<input name="budget" type="number" inputmode="numeric" min="40" max="5000" value="150"></label><label>כמה מארזים<input name="qty" type="number" inputmode="numeric" min="20" max="20000" value="50"></label></div><button class="btn">להתחיל לבנות</button></form></div>
<a href="build.html" class="shot"><img src="img/builder.jpg" alt="בונה המארזים של טוליפ" loading="lazy"></a></section>'''
def qa(open_first=True):
    return '<section class="qs" id="questions"><h2>מה כדאי לדעת לפני שמזמינים</h2><div>' + ''.join(f'<details{" open" if i == 0 and open_first else ""}><summary>{q}</summary><p>{a}</p></details>' for i, (q, a, _) in enumerate(QA)) + '</div></section>'
def card(p, more=False):
    link = f"build.html#pkg={p['id']}"
    sim = '<span class="sim">הדמיה</span>' if p.get('render') else ''  # no photo of this box yet
    return f'<article class="card"{" hidden" if more else ""}><img src="{img(p["photo"])}" alt="{p["name"]}: {contents(p)}" loading="lazy">{sim}<div><h3>{p["name"]}</h3><p>{contents(p)}</p><p class="acts"><a href="#ask" data-box="{p["name"]}">לבקש הצעה</a><a href="{link}">לשנות מוצרים</a></p></div></article>'
P = {p['id']: p for p in pk}
FIRST = ('pkg10', 'pkg13', 'pkg11', 'pkg14', 'pkg09', 'pkg17')
# "Photo of the people" (Ofir chose sketch A, 28 Dec 2026). The box for each occasion is a suggestion that Elinor must approve.
OCC = [('מתנה לפסח', 'לכל עובדי החברה', 'pkg03'),
       ('עובד חדש', 'מזמינים מראש, ונותנים לכל מי שמצטרף', 'pkg02'),
       ('לקוחות ושותפים', 'תודה על שנה של עבודה יחד', 'pkg10'),
       ('סוף שנה', 'להרים כוס עם כל הצוות', 'pkg13')]
def occasion(title, sub, p):
    return f'<article><div><h3>{title}</h3><em>{sub}</em><strong>{p["name"]}</strong><p>{contents(p)}</p><p class="acts"><a href="#ask" data-box="{p["name"]}">לבקש הצעה</a><a href="build.html#pkg={p["id"]}">לשנות מוצרים</a></p></div><img src="{img(p["photo"])}" alt="{p["name"]}: {contents(p)}" loading="lazy"></article>'
STEPS = [('שולחים בקשה', 'כמה מארזים, למתי ובאיזה תקציב. בוואטסאפ או במייל.'),
         ('מקבלים הצעה', 'אדם מטוליפ חוזר אליכם, בדרך כלל תוך כמה שעות בשעות העבודה.'),
         ('מתאימים', 'מחליפים מוצרים, ומוסיפים לוגו או ברכה.'),
         ('אורזים ושולחים', 'למשרד, לבית של כל עובד, או איסוף מהיקב.')]
HERO = '<img class="team" src="img/home/team.jpg" width="1556" height="1143" alt="חברי כפר תקווה אורזים מארזים ביקב טוליפ"><section class="lead"><h1>את המארז שלכם אורזים חברי כפר תקווה</h1><div><p>היקב הוקם בכפר תקווה, יישוב לבוגרים עם צרכים מיוחדים. חברי הכפר שותפים ליצירת היין והמארזים. כל הזמנה עוזרת לנו להמשיך להעסיק אותם.</p><div class="row"><a class="btn" href="#ask">לבקש הצעה</a><a class="btn line" href="#boxes">לראות מארזים</a></div></div></section>'
OCCASIONS = '<section class="occ" id="occasions"><h2>למי המתנה?</h2>' + ''.join(occasion(t, s, P[i]) for t, s, i in OCC) + '</section>'
HOW = '<section class="how" id="how"><h2>מהבקשה ועד המארז</h2><ol class="steps">' + ''.join(f'<li><b>{a}</b><span>{b}</span></li>' for a, b in STEPS) + '</ol></section>'
page = HEAD.format(t='מארזי שי לעסקים · יקב טוליפ', c='one') + HERO + f'''<ul class="facts"><li><b>20</b> מארזים לפחות</li><li><b>15.4</b> הזמנה אחרונה למשלוח לפסח</li><li><b>כשר</b> לפסח, כל המוצרים</li><li><b>לוגו</b> שלכם על המארז, בתוספת תשלום</li></ul>''' + OCCASIONS + f'''<section class="ready" id="boxes"><h2>מארזים מוכנים</h2><div class="grid">{''.join(card(P[i]) for i in FIRST)}{''.join(card(p, True) for p in pk if p['id'] not in FIRST)}</div><button class="more" id="allBoxes">להראות את כל {len(pk)} המארזים</button></section>''' + BUILD + HOW + qa() + FOOT
(HERE / '../index.html').write_text(page)
