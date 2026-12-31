/**
 * Detección automática del idioma del texto que se va a leer en voz alta.
 *
 * No depende de librerías externas ni del idioma seleccionado en la interfaz:
 * primero identifica el sistema de escritura (japonés, coreano, chino, cirílico,
 * árabe, etc.) y, para alfabetos latinos, combina palabras funcionales y
 * caracteres propios de cada idioma. El resultado siempre se ajusta a un
 * código disponible en el catálogo TTS.
 */

import { TTS_LANGUAGES } from "./ttsCatalog.js";

const DEFAULT_LANGUAGE = "es-ES";

const PREFERRED_CODES = {
  es: "es-ES",
  en: "en-US",
  pt: "pt-BR",
  ar: "ar-JO",
};

const SUPPORTED_EXACT = new Map();
const SUPPORTED_BASE = new Map();
for (const item of TTS_LANGUAGES) {
  const code = typeof item === "string" ? item : item?.code;
  if (!code) continue;
  const normalized = normalizeTag(code);
  SUPPORTED_EXACT.set(normalized, code);
  const base = getLanguageBase(code);
  if (base && !SUPPORTED_BASE.has(base)) SUPPORTED_BASE.set(base, code);
}

function normalizeTag(value) {
  return String(value ?? "")
    .trim()
    .replace(/_/g, "-")
    .toLowerCase();
}

export function getLanguageBase(value) {
  return normalizeTag(value).split("-")[0];
}

function normalizeAlias(raw, supported) {
  const normalized = normalizeTag(raw);
  if (!normalized) return "";
  if (supported.exact.has(normalized)) return supported.exact.get(normalized);
  const base = normalized.split("-")[0];
  if (supported.base.has(base)) return supported.base.get(base);
  const iso3 = {
    spa: "es",
    eng: "en",
    fra: "fr",
    deu: "de",
    ger: "de",
    por: "pt",
    ita: "it",
    jpn: "ja",
    kor: "ko",
    zho: "zh",
    cmn: "zh",
    ara: "ar",
    rus: "ru",
    ukr: "uk",
    pol: "pl",
    nld: "nl",
    dut: "nl",
    swe: "sv",
    nor: "no",
    dan: "da",
    fin: "fi",
    ces: "cs",
    slk: "sk",
    slv: "sl",
    hrv: "hr",
    srp: "sr",
    ell: "el",
    gre: "el",
    tur: "tr",
    hun: "hu",
    ron: "ro",
    bul: "bg",
    hin: "hi",
    nep: "ne",
    vie: "vi",
    ind: "id",
    cat: "ca",
    isl: "is",
    ice: "is",
    fas: "fa",
    per: "fa",
    kat: "ka",
    geo: "ka",
    kaz: "kk",
    swa: "sw",
  };
  const alias = iso3[base];
  if (alias && supported.base.has(alias)) return supported.base.get(alias);
  return "";
}

function buildSupported(supported) {
  if (!supported) return { exact: SUPPORTED_EXACT, base: SUPPORTED_BASE };
  const exact = new Map();
  const base = new Map();
  for (const item of supported) {
    const code = typeof item === "string" ? item : item?.code;
    if (!code) continue;
    const normalized = normalizeTag(code);
    exact.set(normalized, code);
    const languageBase = getLanguageBase(code);
    if (languageBase && !base.has(languageBase)) base.set(languageBase, code);
  }
  return { exact, base };
}

/**
 * Normaliza una etiqueta BCP-47 (es-MX, en_GB, spa…) a un código del catálogo
 * TTS. Devuelve la etiqueta de respaldo si no es un idioma disponible.
 */
export function normalizeTtsLanguage(value, fallback = DEFAULT_LANGUAGE, supported = null) {
  const table = buildSupported(supported);
  const normalized = normalizeAlias(value, table);
  if (normalized) return normalized;
  const fallbackCode = normalizeAlias(fallback, table);
  if (fallbackCode) return fallbackCode;
  return table.base.get("es") || table.base.values().next().value || DEFAULT_LANGUAGE;
}

function preferredForBase(base, table, fallbackCode = "") {
  const fallbackBase = getLanguageBase(fallbackCode);
  if (fallbackBase === base && fallbackCode) return fallbackCode;
  const preferred = PREFERRED_CODES[base];
  if (preferred) {
    const normalized = normalizeAlias(preferred, table);
    if (normalized) return normalized;
  }
  return table.base.get(base) || "";
}

function codePointOf(char) {
  return char.codePointAt(0);
}

function isKana(codePoint) {
  return (
    (codePoint >= 0x3040 && codePoint <= 0x30ff) ||
    (codePoint >= 0x31f0 && codePoint <= 0x31ff) ||
    (codePoint >= 0xff66 && codePoint <= 0xff9d)
  );
}

function isHangul(codePoint) {
  return (
    (codePoint >= 0x1100 && codePoint <= 0x11ff) ||
    (codePoint >= 0x3130 && codePoint <= 0x318f) ||
    (codePoint >= 0xa960 && codePoint <= 0xa97f) ||
    (codePoint >= 0xac00 && codePoint <= 0xd7af) ||
    (codePoint >= 0xd7b0 && codePoint <= 0xd7ff)
  );
}

function isHan(codePoint) {
  return (
    (codePoint >= 0x3400 && codePoint <= 0x4dbf) ||
    (codePoint >= 0x4e00 && codePoint <= 0x9fff) ||
    (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
    (codePoint >= 0x20000 && codePoint <= 0x2ebef) ||
    (codePoint >= 0x30000 && codePoint <= 0x323af)
  );
}

function isCyrillic(codePoint) {
  return (
    (codePoint >= 0x0400 && codePoint <= 0x052f) ||
    (codePoint >= 0x1c80 && codePoint <= 0x1c8f) ||
    (codePoint >= 0x2de0 && codePoint <= 0x2dff) ||
    (codePoint >= 0xa640 && codePoint <= 0xa69f)
  );
}

function isArabic(codePoint) {
  return (
    (codePoint >= 0x0600 && codePoint <= 0x06ff) ||
    (codePoint >= 0x0750 && codePoint <= 0x077f) ||
    (codePoint >= 0x08a0 && codePoint <= 0x08ff) ||
    (codePoint >= 0xfb50 && codePoint <= 0xfdff) ||
    (codePoint >= 0xfe70 && codePoint <= 0xfeff)
  );
}

function isDevanagari(codePoint) {
  return codePoint >= 0x0900 && codePoint <= 0x097f;
}

function isGreek(codePoint) {
  return (
    (codePoint >= 0x0370 && codePoint <= 0x03ff) ||
    (codePoint >= 0x1f00 && codePoint <= 0x1fff)
  );
}

function isGeorgian(codePoint) {
  return (
    (codePoint >= 0x10a0 && codePoint <= 0x10ff) ||
    (codePoint >= 0x1c90 && codePoint <= 0x1cbf) ||
    (codePoint >= 0x2d00 && codePoint <= 0x2d2f)
  );
}

function isHebrew(codePoint) {
  return codePoint >= 0x0590 && codePoint <= 0x05ff;
}

const JAPANESE_HAN = new Set(
  "駅円図広気県様楽薬発売読書聞話語電車買飲時東馬鳥竜風飛魚対門問間開関長済歳続経験険働".split(
    "",
  ),
);
const CHINESE_HAN = new Set(
  "这们吗呢吧啊着过没说听见买卖车电气书话读写图广乐药发县样圆个为对时门问间开关长东马鸟龙风飞鱼你您谢请吗啦哦呀很都就也还只再才".split(
    "",
  ),
);

const PERSIAN_CHARS = new Set("پچژگکی".split(""));
const KAZAKH_CHARS = new Set("әғқңөұүһ".split(""));
const UKRAINIAN_CHARS = new Set("їєґі".split(""));
const SERBIAN_CYRILLIC_CHARS = new Set("ђјљњћџ".split(""));

const LATIN_PROFILES = new Map();
function profile(base, words, chars = "") {
  LATIN_PROFILES.set(base, {
    base,
    words: new Set(String(words).split(/\s+/).filter(Boolean)),
    chars: new Set(String(chars).split("")),
  });
}

profile(
  "es",
  "el la los las de del que en un una unes unos por para con no se al es son como más pero sus le ya o este sí porque esta entre cuando muy sin sobre también me hasta hay donde quien desde todo nos durante todos uno les ni contra otros ese eso ante ellos e esto mí antes algunos hola buenos buenas días tardes noches gracias cómo estás está estoy estamos usted ustedes señor señora favor mundo casa libro perro gato mañana noche agua tiempo vida hombre mujer niño niña grande pequeño nuevo viejo bien mal aquí allí ahora después comer beber dormir leer escribir hablar escuchar mirar ver venir ir hacer decir saber poder querer deber tomar dar encontrar pensar amar amigo amiga amor corazón escuela alumno profesor médico ciudad país calle coche tren avión mar montaña bosque flor árbol pájaro pez caballo vaca pequeño pequeña príncipe princesa rey reina día niño niña tiempo",
  "ñ¿¡",
);
profile(
  "en",
  "the and of to in is that it for with as was on are be this have from or by not but they you we at his her their an which will would can could should there what when where who how i he she my your our its been has had do does did were them then than so if about into over after before under again further once here all any both each few more most other some such only own same too very just also hello hi hey good morning evening thanks thank please world house book dog cat today tomorrow night life man woman boy girl new old big small right wrong yes no maybe little prince princess king queen time day child friend love heart school student teacher doctor city country street car train plane sea mountain forest flower tree bird fish horse cow eat drink sleep read write speak listen watch see come go make say know can want must take give find think quick brown fox jumps lazy",
  "",
);
profile(
  "fr",
  "le la les de des du un une et est en que qui dans pour pas sur au aux ce cette ces il elle ils elles nous vous je tu avec mais ou donc or ni car se sa son leur leurs plus moins très être avoir fait comme tout tous par sans sous entre bonjour bonsoir merci salut comment allez-vous quoi où quand pourquoi aujourd'hui demain hier monde maison livre chien chat oui non petit petite prince princesse roi reine temps jour nuit enfant ami amie amour cœur école élève professeur médecin ville pays rue voiture train avion mer mer montagne forêt fleur arbre oiseau poisson cheval vache manger boire dormir lire écrire parler écouter regarder voir venir aller faire dire savoir pouvoir vouloir devoir prendre donner trouver penser aimer",
  "œ",
);
profile(
  "de",
  "der die das den dem des ein eine einen einem einer eines und oder aber ist sind war waren sein nicht mit von zu zum zur im am auf für aus bei nach über unter zwischen ich du er sie es wir ihr sich auch noch nur sehr wie wenn dass weil werden wird wurde haben hat hatte hallo guten tag morgen abend danke bitte welt haus buch hund katze ja nein heute morgen gestern leben mann frau junge mädchen neu alt groß klein gut schlecht klein prinz prinzessin könig königin zeit tag nacht kind freund freundin liebe herz schule schüler lehrer arzt stadt land straße auto zug flugzeug meer berg wald blume baum vogel fisch pferd kuh essen trinken schlafen lesen schreiben sprechen hören schauen sehen kommen gehen machen sagen wissen können wollen müssen nehmen geben finden denken lieben",
  "ß",
);
profile(
  "pt",
  "o a os as de do da dos das um uma uns umas e é em no na nos nas que quem para por com não sim mas ou se seu sua seus suas ao aos à às como mais muito também quando onde porque sobre entre já ainda depois antes sem só todo toda todos todas ser estar ter foi são está estão olá obrigado obrigada bom dia boa tarde boa noite você vocês mundo casa livro cão gato hoje amanhã ontem homem mulher menino menina novo velho grande pequeno bem mal comer beber dormir ler escrever falar ouvir olhar ver vir ir fazer dizer saber poder querer dever tomar dar encontrar pensar amar amigo amiga amor coração escola aluno professor médico cidade país rua carro trem avião mar montanha floresta flor árvore pássaro peixe cavalo vaca pequeno pequena príncipe princesa rei rainha dia tempo criança",
  "ãõç",
);
profile(
  "it",
  "il lo la i gli le di del della dei degli delle un uno una e è in nel nella che chi per con non sì ma o se suo sua al allo alla ai agli alle come più molto anche quando dove perché su tra fra già ancora dopo prima senza solo tutto tutti essere avere sono era stato ciao buongiorno buonasera grazie come stai mondo casa libro cane gatto oggi domani ieri uomo donna ragazzo ragazza nuovo vecchio grande piccolo bene male mangiare bere dormire leggere scrivere parlare ascoltare guardare vedere venire andare fare dire sapere potere volere dovere prendere dare trovare pensare amare amico amica amore cuore scuola studente insegnante medico città paese strada macchina treno aereo mare montagna foresta fiore albero uccello pesce cavallo mucca piccolo piccola principe principessa re regina giorno notte bambino bambina tempo",
  "",
);
profile(
  "ca",
  "el la els les de del dels un una uns unes i és en amb que qui per no sí però o si seu seva al als com més molt també quan on perquè sobre entre ja encara després abans sense només tot tots ser estar tenir ha han són està aquest aquesta això hola bon dia bona tarda gràcies com estàs món casa llibre gos gat avui demà ahir home dona noi noia nou vell gran petit bé mal",
  "·",
);
profile(
  "nl",
  "de het een en van in is op te dat die met voor niet zijn er aan om ook als bij maar door over tot je ik hij zij wij jullie u haar hun dit deze wat wie waar wanneer hoe waarom omdat kan moet zal heeft hebben wordt worden was waren goedemorgen dank bedankt alsjeblieft wereld huis boek hond kat vandaag morgen gisteren man vrouw jongen meisje nieuw oud groot klein goed slecht",
  "",
);
profile(
  "da",
  "og det er en et til på med for ikke som at av den de denne dette men eller fra ved om når hvor hvad hvem hvordan hvorfor fordi kan skal vil har havde blev var været jeg du han hun vi I jer deres sin sit mine dine vores god morgen tak hej verden hus bog hund kat i dag i morgen i går mand kvinde dreng pige ny gammel stor lille god dårlig",
  "æøå",
);
profile(
  "no",
  "og det er en et til på med for ikke som at av den de denne dette men eller fra ved om når hvor hva hvem hvordan hvorfor fordi kan skal vil har hadde ble var vært jeg du han hun vi dere deres sin sitt mine dine våre god morgen takk hei verden hus bok hund katt i dag i morgen i går mann kvinne gutt jente ny gammel stor liten god dårlig",
  "æøå",
);
profile(
  "sv",
  "och det att i en jag hon som han på den med var sig för så till är men ett om hade de av inte mig du henne då sin nu har hans honom skulle hennes där min man ej vid kunde något från ut när efter upp vi dem vara vad över än dig kan sina här ha mot alla under någon eller allt mycket sedan ju denna själv detta åt utan varit hur ingen mitt ni bli blev oss din dessa några deras blir mina samma vilken er sådan vår blivit dess inom mellan sådant varför varje vilka ditt vem vilket sitta sådana vart dina vars vårt våra ert era god morgon tack hej värld hus bok hund katt i dag i morgon i går man kvinna pojke flicka ny gammal stor liten bra dålig",
  "åäö",
);
profile(
  "fi",
  "ja on ei että se hän oli mutta kun jos niin kuin myös vain jo vielä nyt tässä siellä missä miksi miten kuka mikä ovat olla ollut ole minä sinä me te he minun sinun hänen meidän teidän heidän hyvä huomenta kiitos hei maailma talo kirja koira kissa tänään huomenna eilen mies nainen poika tyttö uusi vanha suuri pieni hyvä huono",
  "äö",
);
profile(
  "pl",
  "i w na z do nie to że się jest są był była było byli jak ale lub czy za od po pod nad przed przez dla bez przy o u a też tylko jeszcze już bardzo gdy jeśli ponieważ który która które którzy ten ta to ci te jego jej ich mój twój nasz wasz swój być mieć może można trzeba dzień dobry dziękuję cześć świat dom książka pies kot dziś jutro wczoraj mężczyzna kobieta chłopiec dziewczyna nowy stary duży mały dobrze źle",
  "łśźżćńąę",
);
profile(
  "cs",
  "a v na z do ne to že se je jsou byl byla bylo byli jak ale nebo či za od po pod nad před přes pro bez při o u i také jen ještě už velmi když jestli protože který která které kteří ten ta to ti te jeho její jejich můj tvůj náš váš svůj být mít může lze muset dobrý den děkuji ahoj svět dům kniha pes kočka dnes zítra včera muž žena chlapec dívka nový starý velký malý dobrý špatný",
  "řěů",
);
profile(
  "sk",
  "a v na z do nie to že sa je sú bol bola bolo boli ako alebo či za od po pod nad pred cez pre bez pri o u i tiež len ešte už veľmi keď ak pretože ktorý ktorá ktoré ktorí ten tá to tí tie jeho jej ich môj tvoj náš váš svoj byť mať môže možno treba dobrý deň ďakujem ahoj svet dom kniha pes mačka dnes zajtra včera muž žena chlapec dievča nový starý veľký malý dobrý zlý",
  "ľĺŕô",
);
profile(
  "sl",
  "in v na z do ne je so bil bila bilo bili kot ali oziroma za od po pod nad pred skozi za brez pri o u tudi samo še že zelo ko če ker kateri katera katero kateri ta to ti te njegov njen njihov moj tvoj naš vaš svoj biti imeti lahko se mora dober dan hvala zdravo svet hiša knjiga pes mačka danes jutri včeraj moški ženska fant dekle nov star velik majhen dober slab",
  "čšž",
);
profile(
  "hr",
  "i u na z do ne je su bio bila bilo bili kao ali ili za od po pod nad pred kroz za bez pri o također samo još već vrlo kada ako jer koji koja koje koji taj ta to ti te njegov njezin njihov moj tvoj naš vaš svoj biti imati može može treba dobar dan hvala zdravo svijet kuća knjiga pas mačka danas sutra jučer muškarac žena dječak djevojka nov star velik malen dobar loš",
  "čćđšž",
);
profile(
  "sr",
  "i u na z do ne je su bio bila bilo bili kao ali ili za od po pod nad pred kroz za bez pri o takođe samo još već vrlo kada ako jer koji koja koje koji taj ta to ti te njegov njen njihov moj tvoj naš vaš svoj biti imati može treba dobar dan hvala zdravo svet kuća knjiga pas mačka danas sutra juče muškarac žena dečak devojka nov star velik mali dobar loš",
  "čćđšž",
);
profile(
  "hu",
  "a az és hogy nem is van volt voltak egy meg de vagy csak már még nagyon amikor ha mert amely aki ami ez azt ezt azok ezek én te ő mi ti ők enyém tied övé mienk tietek övék lenni van lehet kell jó napot köszönöm szia világ ház könyv kutya macska ma holnap tegnap férfi nő fiú lány új régi nagy kicsi jó rossz",
  "őű",
);
profile(
  "ro",
  "și în din la de pe cu nu este sunt era erau fi fost un o unei unui acest această acești aceste care ce cine pentru că dar sau dacă când unde cum foarte mai deja încă doar toate tot eu tu el ea noi voi ei ele meu tău său nostru vostru bună ziua mulțumesc salut lume casă carte câine pisică azi mâine ieri bărbat femeie băiat fată nou vechi mare mic bun rău",
  "ăâîșțşţ",
);
profile(
  "is",
  "og að er í á með fyrir ekki sem við hann hún það þeir þær þau ég þú við þið þeir þeirra minn þinn hans hennar okkar ykkar þeirra vera hafa getur skal mun var voru verið góðan dag takk hæ heimur hús bók hundur köttur í dag á morgun í gær maður kona strákur stúlka nýr gamall stór lítill góður slæmur",
  "þð",
);
profile(
  "tr",
  "ve bir bu da de için ile değil olarak çok daha gibi ama veya çünkü ne zaman nerede nasıl kim neden ben sen o biz siz onlar benim senin onun bizim sizin onların olmak var yok demek merhaba günaydın teşekkürler dünya ev kitap köpek kedi bugün yarın dün adam kadın oğlan kız yeni eski büyük küçük iyi kötü",
  "ğış",
);
profile(
  "vi",
  "và là của có không một những các được trong cho với này đó người từ đến khi thì nhưng hoặc nếu vì sao thế nào ai gì tôi bạn anh chị em chúng ta họ xin chào cảm ơn thế giới nhà sách con chó con mèo hôm nay ngày mai hôm qua đàn ông phụ nữ con trai cô gái mới cũ lớn nhỏ tốt xấu",
  "ăâđêôơư",
);
profile(
  "id",
  "dan yang di ke dari untuk dengan tidak ini itu ada adalah saya kamu dia kami kita mereka akan sudah belum bisa harus juga hanya lebih sangat karena jika ketika bagaimana mengapa siapa apa di mana halo terima kasih selamat pagi siang sore malam dunia rumah buku anjing kucing hari ini besok kemarin pria wanita anak laki-laki perempuan baru lama besar kecil baik buruk",
  "",
);
profile(
  "sw",
  "na ya wa kwa ni katika kuwa la hii hiyo huo yeye sisi ninyi wao mimi wewe sio ndiyo lakini au kama kwa sababu lini wapi vipi nani nini sana sana tu pia bado tayari habari asante karibu dunia nyumba kitabu mbwa paka leo kesho jana mwanamume mwanamke mvulana msichana mpya zamani kubwa ndogo nzuri mbaya",
  "",
);

const ARABIC_WORDS = new Set(
  "في من على إلى عن مع هذا هذه الذي التي أن إن كان كانت لا ما هو هي أنا أنت نحن هم لكن أو ثم قد كل بعض غير بين بعد قبل حتى كما عند هنا هناك مرحبا شكرا صباح الخير".split(
    " ",
  ),
);
const PERSIAN_WORDS = new Set(
  "و در به از که این را با برای است بود شد می های یک آن او ما شما آنها من تو خود تا هم نه بله اما یا اگر چون وقتی کجا چگونه چه کسی سلام ممنون صبح بخیر دنیا خانه کتاب سگ گربه امروز فردا دیروز مرد زن پسر دختر جدید قدیمی بزرگ کوچک خوب بد".split(
    " ",
  ),
);
const HINDI_WORDS = new Set(
  "और है हैं का के की में से नहीं यह वह मैं तुम आप को एक यहाँ वहाँ क्या कैसे क्यों कौन कब कहाँ लेकिन या अगर क्योंकि भी बहुत अधिक अब तक पहले बाद में साथ बिना नमस्ते धन्यवाद सुप्रभात दुनिया घर किताब कुत्ता बिल्ली आज कल पुरुष महिला लड़का लड़की नया पुराना बड़ा छोटा अच्छा बुरा".split(
    " ",
  ),
);
const NEPALI_WORDS = new Set(
  "र छ छन् को मा बाट लाई संग हो यो त्यो यी ती म पनि नै धेरै अब अघि पछि बिना तर वा यदि किनभने कहाँ कहिले के कसरी किन को नमस्ते धन्यवाद शुभ प्रभात संसार घर किताब कुकुर बिरालो आज भोलि हिजो पुरुष महिला केटा केटी नयाँ पुरानो ठूलो सानो राम्रो नराम्रो".split(
    " ",
  ),
);

const UKRAINIAN_WORDS = new Set(
  "і й що це як для не на з та але або коли де якщо тому що дуже вже ще тільки привіт дякую світ дім книга собака кіт сьогодні завтра вчора чоловік жінка хлопець дівчина новий старий великий малий добрий поганий".split(
    " ",
  ),
);
const SERBIAN_WORDS = new Set(
  "и у на з до не је су био била било били као али или за од по под над пред кроз без при о такође само још већ врло када ако јер који која које тај та то ти те његов њен њихов мој твој наш ваш свој бити имати може треба добар дан хвала здраво свет кућа књига пас мачка данас сутра јуче мушкарац жена дечак девојка нов стар велики мали добар лош".split(
    " ",
  ),
);

function scoreWords(tokens, wordSet) {
  let score = 0;
  for (const token of tokens) {
    if (token.length <= 1) continue;
    if (wordSet.has(token)) score += 1;
  }
  return score;
}

function detectLatinBase(text, fallbackBase) {
  const lower = text.toLowerCase();
  const tokens = lower.match(/\p{L}+/gu) || [];
  if (tokens.length === 0) return "";
  const uniqueTokens = new Set(tokens);
  let bestBase = "";
  let bestScore = 0;
  const scored = [];
  for (const [base, entries] of LATIN_PROFILES) {
    let score = 0;
    for (const token of uniqueTokens) {
      if (token.length <= 1) continue;
      if (entries.words.has(token)) score += 1;
    }
    for (const char of entries.chars) {
      if (lower.includes(char)) score += 2.5;
    }
    scored.push({ base, score });
    if (score > bestScore + 1e-9) {
      bestScore = score;
      bestBase = base;
    }
  }
  if (bestScore <= 0) return "";
  const tied = scored.filter((item) => Math.abs(item.score - bestScore) < 1e-9).map((item) => item.base);
  if (tied.length > 1 && fallbackBase && tied.includes(fallbackBase)) return fallbackBase;
  return bestBase;
}

function detectArabicBase(text, tokens, fallbackBase) {
  for (const char of text) {
    if (PERSIAN_CHARS.has(char)) return "fa";
  }
  const persian = scoreWords(tokens, PERSIAN_WORDS);
  const arabic = scoreWords(tokens, ARABIC_WORDS);
  if (persian > arabic) return "fa";
  if (arabic > persian) return "ar";
  if (fallbackBase === "fa" || fallbackBase === "ar") return fallbackBase;
  return "ar";
}

function detectCyrillicBase(text, fallbackBase) {
  for (const char of text) {
    if (KAZAKH_CHARS.has(char)) return "kk";
  }
  for (const char of text) if (SERBIAN_CYRILLIC_CHARS.has(char)) return "sr";
  for (const char of text) if (UKRAINIAN_CHARS.has(char)) return "uk";
  const lower = text.toLowerCase();
  const tokens = lower.match(/\p{L}+/gu) || [];
  const uk = scoreWords(tokens, UKRAINIAN_WORDS);
  const sr = scoreWords(tokens, SERBIAN_WORDS);
  if (sr > uk) return "sr";
  if (uk > sr) return "uk";
  if (fallbackBase === "uk" || fallbackBase === "sr" || fallbackBase === "kk") return fallbackBase;
  return "ru";
}

function detectHanBase(text, fallbackBase) {
  let ja = 0;
  let zh = 0;
  for (const char of text) {
    if (JAPANESE_HAN.has(char)) ja += 1;
    if (CHINESE_HAN.has(char)) zh += 1;
  }
  // Palabras frecuentes que suelen aparecer solo en chino simplificado.
  if (/的|了|吗|呢|吧|们|这|那|是|我|你|他|她|它/.test(text)) zh += 1;
  if (
    /日本語|私|彼|彼女|今日|明日|会社|電車|先生|学生|仕事|時間|自分|世界|漢字|東京|学校|料理|友達|家族|生活|昨日|大丈夫|自動車|病院|銀行|郵便局|図書館|飛行機|新幹線/.test(
      text,
    )
  ) {
    ja += 1;
  }
  if (zh > ja) return "zh";
  if (ja > zh) return "ja";
  if (fallbackBase === "ja" || fallbackBase === "zh") return fallbackBase;
  return "zh";
}

function detectBase(text, fallbackBase = "") {
  let kana = 0;
  let hangul = 0;
  let han = 0;
  let arabic = 0;
  let cyrillic = 0;
  let devanagari = 0;
  let greek = 0;
  let georgian = 0;
  let hebrew = 0;
  for (const char of text) {
    const codePoint = codePointOf(char);
    if (isKana(codePoint)) kana += 1;
    else if (isHangul(codePoint)) hangul += 1;
    else if (isHan(codePoint)) han += 1;
    else if (isArabic(codePoint)) arabic += 1;
    else if (isCyrillic(codePoint)) cyrillic += 1;
    else if (isDevanagari(codePoint)) devanagari += 1;
    else if (isGreek(codePoint)) greek += 1;
    else if (isGeorgian(codePoint)) georgian += 1;
    else if (isHebrew(codePoint)) hebrew += 1;
  }
  if (kana > 0) return "ja";
  if (hangul > 0) return "ko";
  if (han > 0) return detectHanBase(text, fallbackBase);
  if (arabic > 0) {
    const tokens = text.toLowerCase().match(/[\u0600-\u06ff]+/g) || [];
    return detectArabicBase(text, tokens, fallbackBase);
  }
  if (cyrillic > 0) return detectCyrillicBase(text, fallbackBase);
  if (devanagari > 0) {
    const tokens = text.match(/[\u0900-\u097f]+/g) || [];
    const ne = scoreWords(tokens, NEPALI_WORDS);
    const hi = scoreWords(tokens, HINDI_WORDS);
    if (ne > hi) return "ne";
    if (hi > ne) return "hi";
    return fallbackBase === "ne" ? "ne" : "hi";
  }
  if (greek > 0) return "el";
  if (georgian > 0) return "ka";
  if (hebrew > 0) return fallbackBase || "";
  return detectLatinBase(text, fallbackBase);
}

/**
 * Detecta el idioma del texto y devuelve un código del catálogo TTS.
 * Si no hay señal suficiente usa `fallback` (normalmente el idioma de la voz
 * seleccionada) y, en último término, español.
 */
export function detectTtsLanguage(text, { fallback = DEFAULT_LANGUAGE, supported = null } = {}) {
  const table = buildSupported(supported);
  const fallbackCode = normalizeTtsLanguage(fallback, DEFAULT_LANGUAGE, supported);
  const fallbackBase = getLanguageBase(fallbackCode);
  const normalizedText = String(text ?? "").trim();
  if (!normalizedText) return fallbackCode;
  const base = detectBase(normalizedText, fallbackBase);
  if (!base) return fallbackCode;
  const code = preferredForBase(base, table, fallbackCode);
  if (code) return code;
  // Hay señal de un idioma que no está en el catálogo (p. ej. hebreo):
  // conservamos la voz de respaldo para no romper la lectura.
  return fallbackCode;
}

export function hasSupportedLanguage(value, supported = null) {
  const table = buildSupported(supported);
  return Boolean(normalizeAlias(value, table));
}
