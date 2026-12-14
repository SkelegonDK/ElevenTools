/**
 * The languages the translation agents can work in, and what makes each agent
 * language-specific: `brief` is the conventions its translator and reviewer are
 * held to. Shared by the client (picker) and the server (prompts, validation),
 * so nothing here may import server-only code.
 */

export interface TargetLanguage {
  /** BCP-47 tag: what the UI, the API and output filenames use. */
  code: string
  name: string
  native: string
  /** ISO-639-3 codes ElevenLabs can report for this language when it is the source. */
  iso3: string[]
  rtl?: boolean
  /** Written without spaces between words, so segments join without a separator. */
  noSpaces?: boolean
  brief: string
}

export const TARGET_LANGUAGES: TargetLanguage[] = [
  {
    code: 'en',
    name: 'English',
    native: 'English',
    iso3: ['eng'],
    brief:
      'Use natural, idiomatic English and keep spelling conventions consistent. Do not calque source-language word order or idioms.',
  },
  {
    code: 'es-ES',
    name: 'Spanish (Spain)',
    native: 'Español (España)',
    iso3: ['spa'],
    brief:
      'Use Peninsular Spanish vocabulary. Informal plural is "vosotros"; keep tú/usted consistent per speaker. Use opening ¿ and ¡. Avoid Latin American regionalisms.',
  },
  {
    code: 'es-419',
    name: 'Spanish (Latin America)',
    native: 'Español (Latinoamérica)',
    iso3: ['spa'],
    brief:
      'Use neutral Latin American Spanish: "ustedes" as the only second-person plural, no "vosotros" and no country-specific slang unless the source calls for it. Use opening ¿ and ¡.',
  },
  {
    code: 'fr',
    name: 'French',
    native: 'Français',
    iso3: ['fra'],
    brief:
      'Keep tu/vous consistent per speaker and addressee. Follow French typography: a non-breaking space before ; : ! ? and guillemets « » for quotes. Watch agreement of participles.',
  },
  {
    code: 'de',
    name: 'German',
    native: 'Deutsch',
    iso3: ['deu'],
    brief:
      'Keep du/Sie consistent per speaker and addressee. Capitalise nouns. Sentence-final verbs often cross segment boundaries, so distribute meaning so that the sequence still reads as correct German.',
  },
  {
    code: 'it',
    name: 'Italian',
    native: 'Italiano',
    iso3: ['ita'],
    brief:
      'Keep tu/Lei consistent per speaker and addressee. Drop subject pronouns where natural Italian would. Use accents correctly (è, perché).',
  },
  {
    code: 'pt-PT',
    name: 'Portuguese (Portugal)',
    native: 'Português (Portugal)',
    iso3: ['por'],
    brief:
      'Use European Portuguese vocabulary and syntax, including enclitic pronouns (diz-me) and "estar a + infinitive". Avoid Brazilian forms.',
  },
  {
    code: 'pt-BR',
    name: 'Portuguese (Brazil)',
    native: 'Português (Brasil)',
    iso3: ['por'],
    brief:
      'Use Brazilian Portuguese vocabulary and syntax, "você" as default address and gerunds (estou fazendo). Avoid European Portuguese forms.',
  },
  {
    code: 'nl',
    name: 'Dutch',
    native: 'Nederlands',
    iso3: ['nld'],
    brief:
      'Keep je/u consistent per speaker and addressee. Write compounds as one word. Avoid English loan structures that Dutch does not use.',
  },
  {
    code: 'da',
    name: 'Danish',
    native: 'Dansk',
    iso3: ['dan'],
    brief:
      'Use modern Danish with "du" as the default address unless the source is clearly formal. Write compounds as one word and do not leave anglicisms where Danish has a natural term.',
  },
  {
    code: 'sv',
    name: 'Swedish',
    native: 'Svenska',
    iso3: ['swe'],
    brief:
      'Use modern Swedish with "du" as the default address. Write compounds as one word. Do not mix in Danish or Norwegian forms.',
  },
  {
    code: 'nb',
    name: 'Norwegian (Bokmål)',
    native: 'Norsk (bokmål)',
    iso3: ['nor', 'nob'],
    brief:
      'Write Bokmål, not Nynorsk, with "du" as the default address. Write compounds as one word. Do not mix in Danish or Swedish forms.',
  },
  {
    code: 'fi',
    name: 'Finnish',
    native: 'Suomi',
    iso3: ['fin'],
    brief:
      'Use correct case endings and possessive suffixes. Use standard written Finnish unless the source is clearly colloquial, and do not mirror source-language word order.',
  },
  {
    code: 'pl',
    name: 'Polish',
    native: 'Polski',
    iso3: ['pol'],
    brief:
      'Check case and aspect, and keep the speaker\'s gender agreement consistent. Use Pan/Pani for formal address. Quotes use „ ”.',
  },
  {
    code: 'cs',
    name: 'Czech',
    native: 'Čeština',
    iso3: ['ces'],
    brief:
      'Check case and verb aspect, and keep ty/vy consistent. Use standard written Czech unless the source is clearly colloquial. Quotes use „ “.',
  },
  {
    code: 'ro',
    name: 'Romanian',
    native: 'Română',
    iso3: ['ron'],
    brief:
      'Use the comma-below letters ș and ț, not the cedilla forms. Keep tu/dumneavoastră consistent per speaker and addressee.',
  },
  {
    code: 'el',
    name: 'Greek',
    native: 'Ελληνικά',
    iso3: ['ell'],
    brief:
      'Use Greek script with monotonic accents. The Greek question mark is ";". Keep εσύ/εσείς consistent per speaker and addressee.',
  },
  {
    code: 'uk',
    name: 'Ukrainian',
    native: 'Українська',
    iso3: ['ukr'],
    brief:
      'Use standard Ukrainian vocabulary, not Russianisms or surzhyk. Keep ти/ви consistent per speaker and addressee. Quotes use « ».',
  },
  {
    code: 'ru',
    name: 'Russian',
    native: 'Русский',
    iso3: ['rus'],
    brief:
      'Check case and verb aspect, and keep ты/вы consistent per speaker and addressee. Quotes use « ».',
  },
  {
    code: 'tr',
    name: 'Turkish',
    native: 'Türkçe',
    iso3: ['tur'],
    brief:
      'Keep sen/siz consistent per speaker and addressee. Turkish is verb-final, so distribute meaning across segments so the sequence still reads as correct Turkish. Distinguish i/ı and İ/I.',
  },
  {
    code: 'ar',
    name: 'Arabic',
    native: 'العربية',
    iso3: ['ara'],
    rtl: true,
    brief:
      'Use Modern Standard Arabic unless the operator notes ask for a dialect. Use Arabic punctuation (، ؛ ؟). Keep gender agreement correct for speakers and addressees.',
  },
  {
    code: 'he',
    name: 'Hebrew',
    native: 'עברית',
    iso3: ['heb'],
    rtl: true,
    brief:
      'Use modern Israeli Hebrew without niqqud. Keep gender agreement correct for speakers and addressees, and do not transliterate where a Hebrew term is standard.',
  },
  {
    code: 'fa',
    name: 'Persian',
    native: 'فارسی',
    iso3: ['fas'],
    rtl: true,
    brief:
      'Use Iranian Persian with Persian letters (ی ک, not ي ك) and punctuation (، ؛ ؟). Keep to/shoma consistent per speaker and addressee.',
  },
  {
    code: 'hi',
    name: 'Hindi',
    native: 'हिन्दी',
    iso3: ['hin'],
    brief:
      'Use Devanagari and everyday spoken Hindi, not heavily Sanskritised forms. Keep आप/तुम consistent per speaker and addressee. End sentences with the danda (।).',
  },
  {
    code: 'id',
    name: 'Indonesian',
    native: 'Bahasa Indonesia',
    iso3: ['ind'],
    brief:
      'Use standard Indonesian, not Malay. Use correct affixes, and match formality with Anda or kamu as the source tone requires.',
  },
  {
    code: 'vi',
    name: 'Vietnamese',
    native: 'Tiếng Việt',
    iso3: ['vie'],
    brief:
      'Include all tone marks. Pronouns depend on the relationship between speakers, so choose them from context and keep them consistent.',
  },
  {
    code: 'th',
    name: 'Thai',
    native: 'ไทย',
    iso3: ['tha'],
    noSpaces: true,
    brief:
      'Written without spaces between words; use spaces only between phrases. Choose polite particles (ครับ/ค่ะ) to match the speaker when gender is clear from context.',
  },
  {
    code: 'ja',
    name: 'Japanese',
    native: '日本語',
    iso3: ['jpn'],
    noSpaces: true,
    brief:
      'Keep one politeness level (です・ます or plain) per speaker. Use Japanese punctuation (、。「」) and no spaces between words. Japanese is verb-final, so distribute meaning across segments so the sequence reads naturally.',
  },
  {
    code: 'ko',
    name: 'Korean',
    native: '한국어',
    iso3: ['kor'],
    brief:
      'Keep one speech level per speaker and use standard spacing rules. Korean is verb-final, so distribute meaning across segments so the sequence reads naturally. Avoid overusing pronouns.',
  },
  {
    code: 'zh-Hans',
    name: 'Chinese (Simplified)',
    native: '简体中文',
    iso3: ['zho', 'cmn'],
    noSpaces: true,
    brief:
      'Use Simplified characters and Mainland usage with full-width punctuation (，。？！). Do not put spaces between Chinese characters.',
  },
  {
    code: 'zh-Hant',
    name: 'Chinese (Traditional)',
    native: '繁體中文',
    iso3: ['zho', 'cmn'],
    noSpaces: true,
    brief:
      'Use Traditional characters and Taiwan usage with full-width punctuation (，。？！). Do not put spaces between Chinese characters.',
  },
]

const BY_CODE = new Map(TARGET_LANGUAGES.map((l) => [l.code, l]))

export function getTargetLanguage(code: string): TargetLanguage | undefined {
  return BY_CODE.get(code)
}

/** One-click ranges of languages for the picker. */
export const LANGUAGE_PRESETS: Array<{ id: string; label: string; codes: string[] }> = [
  {
    id: 'global',
    label: 'Global 10',
    codes: ['en', 'es-419', 'fr', 'de', 'pt-BR', 'zh-Hans', 'ja', 'ko', 'ar', 'hi'],
  },
  { id: 'nordics', label: 'Nordics', codes: ['da', 'sv', 'nb', 'fi'] },
  { id: 'europe', label: 'Europe', codes: ['en', 'es-ES', 'fr', 'de', 'it', 'pt-PT', 'nl', 'pl'] },
  { id: 'americas', label: 'Americas', codes: ['en', 'es-419', 'pt-BR', 'fr'] },
  {
    id: 'asia',
    label: 'Asia-Pacific',
    codes: ['zh-Hans', 'zh-Hant', 'ja', 'ko', 'hi', 'id', 'vi', 'th'],
  },
  { id: 'mena', label: 'Middle East', codes: ['ar', 'he', 'fa', 'tr'] },
]

/** Scribe reports ISO-639-3. Case-insensitive so a hand-entered hint also matches. */
export function isSourceLanguage(language: TargetLanguage, sourceCode: string | null): boolean {
  return !!sourceCode && language.iso3.includes(sourceCode.toLowerCase())
}

function baseName(language: TargetLanguage): string {
  return language.name.replace(/ \(.*\)$/, '')
}

/** A readable source-language name for prompts. Falls back to the raw code. */
export function sourceLanguageName(sourceCode: string): string {
  const match = TARGET_LANGUAGES.find((l) => isSourceLanguage(l, sourceCode))
  return match ? baseName(match) : sourceCode
}

/** Options for the "language spoken in the audio" hint, one per spoken language. */
export const SOURCE_LANGUAGE_OPTIONS: Array<{ code: string; name: string }> = Array.from(
  new Map(TARGET_LANGUAGES.map((l) => [l.iso3[0], baseName(l)]))
)
  .map(([code, name]) => ({ code, name }))
  .sort((a, b) => a.name.localeCompare(b.name))

/** Whether this ISO-639-3 source language is written right to left. */
export function sourceIsRtl(sourceCode: string): boolean {
  const lowered = sourceCode.toLowerCase()
  if (lowered === 'urd' || lowered === 'pus' || lowered === 'snd') return true
  return !!TARGET_LANGUAGES.find((l) => isSourceLanguage(l, lowered))?.rtl
}

/** Whether text in this ISO-639-3 source language is written without word spaces. */
export function sourceUsesNoSpaces(sourceCode: string): boolean {
  const lowered = sourceCode.toLowerCase()
  if (lowered === 'yue' || lowered === 'lao' || lowered === 'mya') return true
  return !!TARGET_LANGUAGES.find((l) => isSourceLanguage(l, lowered))?.noSpaces
}
