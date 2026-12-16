/**
 * CineLingua AI辞書サーバー (Google Apps Script)
 *
 * サイトから {"word": "hello"} を受け取り、OpenRouter のAIに意味を聞いて
 * {"word", "partOfSpeech", "definition", "examples", "synonyms", "antonyms"} を返す。
 *
 * 設定（プロジェクトの設定 → スクリプト プロパティ）:
 *   OPENROUTER_API_KEY  … 必須。OpenRouterのAPIキー（sk-or-... で始まる）
 *   MODEL               … 必須。使うAIのID。無料のAI（名前が :free で終わるもの）を指定する
 *                         カンマ区切りで複数書くと、1つ目が失敗したとき次のAIを自動で使う
 *                         例: google/gemma-4-31b-it:free,google/gemma-4-26b-a4b-it:free
 *   ALLOW_PAID          … 任意。true にしたときだけ有料のAIも使える（未設定なら無料のAIのみ）
 *
 * APIキーはコードに直接書かないこと（このファイルはGitHubで公開されるため）。
 */

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const CACHE_SECONDS = 6 * 60 * 60; // 同じ単語は6時間キャッシュして、無料AIの回数制限を節約する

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
  const models = getModels_();
  return json_({ ok: true, apiKeyConfigured: hasKey, models: models, freeOnly: !allowPaid_(), modelIsFree: models.length > 0 && models.every(isFree_) });
}

/** エディタで実行して動作確認する用 */
function testLookUp() {
  console.log(JSON.stringify(lookUp_('welcome'), null, 2));
}

// ---------------------------------------------------------------

function lookUp_(word) {
  const apiKey = PropertiesService.getScriptProperties().getProperty('OPENROUTER_API_KEY');
  if (!apiKey) throw new Error('OPENROUTER_API_KEY がスクリプト プロパティに設定されていません');
  const models = getModels_();
  if (!models.length) throw new Error('MODEL がスクリプト プロパティに設定されていません（:free で終わる無料のAIのIDを入れてください）');
  const paid = models.filter(function (m) { return !isFree_(m); });
  if (paid.length && !allowPaid_()) {
    throw new Error('MODEL「' + paid.join(', ') + '」は無料のAIではありません。:free で終わるIDを指定してください');
  }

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

  const request = {
    method: 'post',
    contentType: 'application/json',
    headers: {
      Authorization: 'Bearer ' + apiKey,
      'X-Title': 'CineLingua AI Dictionary',
    },
    payload: JSON.stringify(Object.assign(
      // 1つなら model、複数なら models（OpenRouterが順番に試す）
      models.length > 1 ? { models: models } : { model: models[0] },
      {
        // Gemmaなど一部のAIは system メッセージを受け付けないので、指示はすべて user にまとめる
        messages: [
          { role: 'user', content: 'あなたは正確な英和辞書です。指定された形式のJSONだけを出力します。\n\n' + prompt },
        ],
        temperature: 0.2,
        max_tokens: 2000, // 推論するAIは答える前に考える分も数えるので多めにする
      }
    )),
    muteHttpExceptions: true,
  };

  // 無料AIは混んでいて一時的に断られる（rate-limited / 429）ことがあるので、少し待って2回まで再挑戦する
  let status = 0;
  let data = {};
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) Utilities.sleep(1500 * attempt);
    const res = UrlFetchApp.fetch(OPENROUTER_URL, request);
    status = res.getResponseCode();
    data = JSON.parse(res.getContentText() || '{}');
    if (!isRateLimited_(status, data)) break;
  }
  if (status !== 200 || data.error) {
    const err = data.error || {};
    let msg = err.message || ('HTTP ' + status);
    // 「Provider returned error」のときは、提供元の本当のエラー内容が metadata に入っている
    const meta = err.metadata || {};
    if (meta.provider_name) msg += ' [' + meta.provider_name + ']';
    if (meta.raw) msg += ' ' + String(typeof meta.raw === 'string' ? meta.raw : JSON.stringify(meta.raw)).slice(0, 300);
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

/** 余計な文字を取り、英単語として妥当なものだけ通す（いたずらや無料AIの回数の浪費を防ぐ） */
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

function getModels_() {
  return String(PropertiesService.getScriptProperties().getProperty('MODEL') || '')
    .split(',')
    .map(function (m) { return m.trim(); })
    .filter(Boolean);
}

/** 混雑で一時的に断られたかどうか */
function isRateLimited_(status, data) {
  if (status === 429) return true;
  const err = (data && data.error) || {};
  const text = String(err.message || '') + ' ' + JSON.stringify(err.metadata || {});
  return /rate.?limit/i.test(text);
}

/** 無料のAIかどうか（OpenRouterの無料AIはIDが :free で終わる） */
function isFree_(model) {
  return /:free$/.test(model || '');
}

function allowPaid_() {
  return PropertiesService.getScriptProperties().getProperty('ALLOW_PAID') === 'true';
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
