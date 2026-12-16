/**
 * CineLingua AI辞書サーバー (Google Apps Script)
 *
 * サイトから {"word": "hello"} を受け取り、OpenRouter のAIに意味を聞いて
 * {"word", "partOfSpeech", "definition", "examples", "synonyms", "antonyms"} を返す。
 *
 * 設定（プロジェクトの設定 → スクリプト プロパティ）:
 *   OPENROUTER_API_KEY  … 必須。OpenRouterのAPIキー（sk-or-... で始まる）
 *   MODEL               … 任意。使うAIモデル名。未設定なら DEFAULT_MODEL
 *
 * APIキーはコードに直接書かないこと（このファイルはGitHubで公開されるため）。
 */

const DEFAULT_MODEL = 'openrouter/auto';
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const CACHE_SECONDS = 6 * 60 * 60; // 同じ単語は6時間キャッシュして、AIの利用料を節約する

/** サイトからの問い合わせ (POST) */
function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const word = normalizeWord_(body.word);
    if (!word) {
      return json_({ error: '英単語を1つ送ってください（英字・アポストロフィ・ハイフンのみ、40文字まで）' });
    }

    const cache = CacheService.getScriptCache();
    const cacheKey = 'w:' + word.toLowerCase();
    const cached = cache.get(cacheKey);
    if (cached) return json_(JSON.parse(cached));

    const result = lookUp_(word);
    cache.put(cacheKey, JSON.stringify(result), CACHE_SECONDS);
    return json_(result);
  } catch (err) {
    console.error(err);
    return json_({ error: '検索に失敗しました: ' + err.message });
  }
}

/** ブラウザでURLを開いたときの動作確認用 (GET) */
function doGet() {
  const hasKey = !!PropertiesService.getScriptProperties().getProperty('OPENROUTER_API_KEY');
  return json_({ ok: true, apiKeyConfigured: hasKey, model: getModel_() });
}

/** エディタで実行して動作確認する用 */
function testLookUp() {
  console.log(JSON.stringify(lookUp_('welcome'), null, 2));
}

// ---------------------------------------------------------------

function lookUp_(word) {
  const apiKey = PropertiesService.getScriptProperties().getProperty('OPENROUTER_API_KEY');
  if (!apiKey) throw new Error('OPENROUTER_API_KEY がスクリプト プロパティに設定されていません');

  const prompt =
    '英単語「' + word + '」を、日本人の英語学習者向けに解説してください。\n' +
    '次の形のJSONだけを返してください（説明文やコードブロックは不要）:\n' +
    '{\n' +
    '  "word": "見出し語（先頭大文字）",\n' +
    '  "partOfSpeech": "品詞（日本語。複数あれば / で区切る）",\n' +
    '  "definition": "日本語の意味（品詞ごとに（名詞）…のように）",\n' +
    '  "examples": ["英語の例文 (日本語訳)", "英語の例文 (日本語訳)"],\n' +
    '  "synonyms": ["類義語"],\n' +
    '  "antonyms": ["対義語"]\n' +
    '}\n' +
    '類義語・対義語がなければ空の配列にしてください。';

  const res = UrlFetchApp.fetch(OPENROUTER_URL, {
    method: 'post',
    contentType: 'application/json',
    headers: {
      Authorization: 'Bearer ' + apiKey,
      'X-Title': 'CineLingua AI Dictionary',
    },
    payload: JSON.stringify({
      model: getModel_(),
      messages: [
        { role: 'system', content: 'あなたは正確な英和辞書です。指定された形式のJSONだけを出力します。' },
        { role: 'user', content: prompt },
      ],
      temperature: 0.2,
      max_tokens: 600,
    }),
    muteHttpExceptions: true,
  });

  const status = res.getResponseCode();
  const data = JSON.parse(res.getContentText() || '{}');
  if (status !== 200 || data.error) {
    const msg = (data.error && data.error.message) || ('HTTP ' + status);
    throw new Error('OpenRouter Error: ' + msg);
  }

  const text = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  if (!text) throw new Error('AIから空の返事が返りました');

  const parsed = parseJson_(text);
  return {
    word: String(parsed.word || word),
    partOfSpeech: String(parsed.partOfSpeech || ''),
    definition: String(parsed.definition || ''),
    examples: toStringArray_(parsed.examples),
    synonyms: toStringArray_(parsed.synonyms),
    antonyms: toStringArray_(parsed.antonyms),
  };
}

/** 余計な文字を取り、英単語として妥当なものだけ通す（いたずらやAI料金の浪費を防ぐ） */
function normalizeWord_(raw) {
  const w = String(raw || '').trim().replace(/[’]/g, "'");
  if (!/^[A-Za-z][A-Za-z'\-]{0,39}$/.test(w)) return '';
  return w;
}

/** AIの返事からJSON部分を取り出す（```json ... ``` で囲まれていても読めるように） */
function parseJson_(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('AIの返事をJSONとして読めませんでした');
  return JSON.parse(text.slice(start, end + 1));
}

function toStringArray_(v) {
  return Array.isArray(v) ? v.map(String).filter(Boolean).slice(0, 5) : [];
}

function getModel_() {
  return PropertiesService.getScriptProperties().getProperty('MODEL') || DEFAULT_MODEL;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
