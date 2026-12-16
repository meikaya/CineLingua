// contents-6.js
'use strict';

// ▼▼▼ AI辞書用のGAS URL ▼▼▼
const GAS_API_URL = "https://script.google.com/macros/s/AKfycbw0tJOKdWNiuKvXh1Q8sVkIreJyXXpy6kQr9Zcz20_zdFpDATxg5so77OemMKO_EjMU/exec";

// グローバル変数
let ytplayer = null;
let eventsData = [];
let subtitleInterval = null;
let wordbook = JSON.parse(localStorage.getItem('wordbook') || '[]');

// 状態管理
let isAutoScroll = true;
let isAnimating = false;
let animCancelToken = null;
let activeIndex = -1;
let videoId = null;       // 動画ID
let isYtApiReady = false; // YouTube APIの準備状況

// DOM参照
let enBox = null;
let jaBox = null;
let enItems = [];
let jaItems = [];
let btnUp = null;
let btnDown = null;
let sharedScrollTop = 0;

const ANIM_DURATION_MS = 100;
const SCROLL_THROTTLE_MS = 80;

function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
function now() { return performance.now(); }

// --- DOM要素のイベント設定 ---
const openNav = document.getElementById('open_nav');
const nav = document.getElementById('nav');
const btnTrigger = document.querySelector('.btn-trigger');

if (openNav && nav) {
    openNav.addEventListener('click', () => nav.classList.toggle('show'));
}
if (btnTrigger) {
    btnTrigger.addEventListener('click', function () { this.classList.toggle('active'); });
}

// --- ▼▼▼ 重要: YouTubeプレーヤー作成ロジックの改善 ▼▼▼ ---

// 1. YouTube APIが「準備できたよ」と呼んでくる関数 (グローバルに定義必須)
window.onYouTubeIframeAPIReady = function () {
    console.log('[YouTube API] Ready event received.');
    isYtApiReady = true; // 旗を上げる
    tryCreatePlayer();   // プレーヤー作成を試みる
};

// 2. プレーヤー作成を試みる関数 (データとAPIの両方が揃ったら実行)
function tryCreatePlayer() {
    // まだIDがない、またはAPIが来てないなら何もしない
    if (!videoId || !isYtApiReady) {
        console.log(`[Player check] Waiting... (videoId: ${!!videoId}, API: ${isYtApiReady})`);
        return;
    }

    // すでにプレーヤーがあるなら作らない
    if (ytplayer) return;

    console.log(`[Player check] All ready! Creating player for ${videoId}...`);
    
    const playerDiv = document.getElementById('player');
    if (!playerDiv) return;

    ytplayer = new YT.Player('player', {
        videoId: videoId,
        host: 'https://www.youtube.com',
        playerVars: {
            origin: window.location.origin,
            enablejsapi: 1,
            rel: 0,
            playsinline: 1
        },
        events: {
            onStateChange: onPlayerStateChange,
            onError: onPlayerError
        }
    });
    window.ytplayer = ytplayer;
}


// YouTubeで再生できないとき、理由を画面に出す
function onPlayerError(e) {
    console.error('[YouTube Error]', e.data);
    const reasons = {
        2: '動画IDが正しくありません。',
        5: 'このブラウザでは再生できない動画です。',
        100: '動画が削除されたか、非公開になっています。',
        101: 'この動画は、投稿者の設定や著作権の申し立てにより、このサイトでは再生できません。',
        150: 'この動画は、投稿者の設定や著作権の申し立てにより、このサイトでは再生できません。'
    };
    const box = document.getElementById('player');
    if (!box) return;
    const msg = document.createElement('div');
    msg.className = 'player-error';
    msg.style.cssText = 'display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:8px;padding:24px;background:#1f1f1f;color:#ddd';
    msg.innerHTML = '<p style="font-size:18px;font-weight:700;color:#ff8b5e">動画を再生できません</p>';
    const p = document.createElement('p');
    p.textContent = reasons[e.data] || `YouTubeのエラー（コード ${e.data}）が発生しました。`;
    msg.appendChild(p);
    const link = document.createElement('a');
    link.href = 'contents-1.html';
    link.textContent = '映画一覧に戻る';
    link.style.color = '#ff8b5e';
    msg.appendChild(link);
    const iframe = document.getElementById('player');
    iframe.replaceWith(msg);
}

// --- 動画ごとのクイズ (json/quiz.json) ---
async function renderQuiz(videoKey) {
    const box = document.getElementById('quiz-content');
    if (!box) return;
    let items = [];
    try {
        const res = await fetch('json/quiz.json');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const all = await res.json();
        items = all[videoKey] || [];
    } catch (e) {
        console.error('[クイズ読み込みエラー]', e);
    }

    box.innerHTML = '';
    if (!items.length) {
        const p = document.createElement('p');
        p.className = 'quiz-loading';
        p.textContent = 'この動画のクイズは準備中です。';
        box.appendChild(p);
        return;
    }

    items.forEach((q) => {
        const item = document.createElement('div');
        item.className = 'quiz-item';

        const question = document.createElement('p');
        question.className = 'question';
        question.textContent = q.question;
        item.appendChild(question);

        if (q.sentence) {
            const sentence = document.createElement('p');
            sentence.className = 'question-sentence';
            sentence.textContent = q.sentence;
            item.appendChild(sentence);
        }

        const container = document.createElement('div');
        container.className = 'answer-container';
        const button = document.createElement('button');
        button.className = 'answer-button';
        button.type = 'button';
        button.textContent = '答えを表示';
        const answer = document.createElement('p');
        answer.className = 'answer-text hidden';
        answer.textContent = q.answer;
        container.append(button, answer);
        item.appendChild(container);

        box.appendChild(item);
    });
}

// --- 初期化処理 (init) ---
async function init() {
    console.log('init() called');
    enBox = document.querySelectorAll('.lang-text')[0];
    jaBox = document.querySelectorAll('.lang-text')[1];

    try {
        // 動画IDの取得
        const videoParam = new URLSearchParams(window.location.search).get('video') || 'default';
        const mapRes = await fetch('json/subtitle_map.json');
        if(!mapRes.ok) throw new Error('subtitle_map.json load failed');
        
        const map = await mapRes.json();
        const entry = map[videoParam] || map['default'];
        
        videoId = entry?.videoId || 'M7lc1UVf-VE'; // IDを確保
        console.log('[Data Loaded] Video ID:', videoId);

        // 字幕データの取得
        const subRes = await fetch(entry.subtitle);
        if(!subRes.ok) throw new Error('Subtitle load failed');
        eventsData = await subRes.json();
        window.eventsData = eventsData;

    } catch (err) {
        console.error('[Init Error]', err);
        // エラー時はデフォルト値をセットして動かす
        videoId = 'M7lc1UVf-VE';
        eventsData = [];
    }

    // 字幕を描画
    renderSubtitles();
    renderQuiz(new URLSearchParams(window.location.search).get('video') || 'default');
    bindTabButtons();
    
    // データが揃ったのでプレーヤー作成を試みる
    tryCreatePlayer();
    
    // スクロール監視開始
    attachScrollWatchers();
}

// --- その他の関数群 (変更なしだが、動作に必要なため記述) ---

function computeIdealScrollTop(box, el) {
    if (!box || !el) return 0;
    const offset = el.offsetTop || 0;
    return Math.max(0, offset - 8);
}

function animateScrollTo(targetTop) {
    if (!enBox || !jaBox) return Promise.resolve();
    if (animCancelToken) { animCancelToken(); animCancelToken = null; }

    const startEn = enBox.scrollTop;
    const startJa = jaBox.scrollTop;
    const deltaEn = targetTop - startEn;
    const deltaJa = targetTop - startJa;
    const startTime = now();
    let rafId = null;
    isAnimating = true;

    const step = () => {
        const t = now() - startTime;
        const p = clamp(t / ANIM_DURATION_MS, 0, 1);
        const ease = p * (2 - p);
        enBox.scrollTop = startEn + deltaEn * ease;
        jaBox.scrollTop = startJa + deltaJa * ease;
        sharedScrollTop = enBox.scrollTop;

        if (p < 1) {
            rafId = requestAnimationFrame(step);
        } else {
            isAnimating = false;
        }
    };
    rafId = requestAnimationFrame(step);
    
    animCancelToken = () => {
        if(rafId) cancelAnimationFrame(rafId);
        isAnimating = false;
    };
}

function updateHighlight(index) {
    activeIndex = index;
    document.querySelectorAll('.lang-text p').forEach(p => {
        p.classList.toggle('active', Number(p.dataset.index) === index);
    });
    updateScrollButtonsVisual();
}

function updateScrollButtonsVisual() {
    const enActive = enBox?.classList.contains('active');
    const box = enActive ? enBox : jaBox;
    const items = enActive ? enItems : jaItems;
    if (!box || !items || !items.length) { hideScrollButtons(); return; }
    
    const item = items[activeIndex >= 0 ? activeIndex : 0];
    if (!item) { hideScrollButtons(); return; }

    const targetTop = item.offsetTop;
    const targetBottom = targetTop + item.offsetHeight;
    const scrollTop = box.scrollTop;
    const scrollBottom = scrollTop + box.clientHeight;
    const PADDING = 10;

    if (btnUp) btnUp.style.display = (targetBottom < scrollTop + PADDING) ? 'block' : 'none';
    if (btnDown) btnDown.style.display = (targetTop > scrollBottom - PADDING) ? 'block' : 'none';
}

function hideScrollButtons() {
    if (btnUp) btnUp.style.display = 'none';
    if (btnDown) btnDown.style.display = 'none';
}

function onLineClick(index) {
    updateHighlight(index);
    isAutoScroll = true;
    requestAnimationFrame(() => {
        const enActive = enBox.classList.contains('active');
        const box = enActive ? enBox : jaBox;
        const items = enActive ? enItems : jaItems;
        const target = items[activeIndex];
        if (target) animateScrollTo(computeIdealScrollTop(box, target));
    });
    const ev = eventsData[index];
    if (ytplayer && ev && typeof ev.start === 'number') {
        ytplayer.seekTo(ev.start, true);
    }
}

// scripts/contents-6.js の renderSubtitles 関数のみ書き換え

function renderSubtitles() {
    console.log("[DEBUG] renderSubtitles CALLED");
    enBox = document.querySelectorAll('.lang-text')[0];
    jaBox = document.querySelectorAll('.lang-text')[1];
    if (!enBox || !jaBox) return;

    enBox.innerHTML = ''; jaBox.innerHTML = '';
    const fragEn = document.createDocumentFragment();
    const fragJa = document.createDocumentFragment();

    eventsData.forEach((ev, idx) => {
        // --- 英語字幕 ---
        const pEn = document.createElement('p');
        pEn.className = 'subtitle-line';
        pEn.dataset.index = idx;
        
        // ▼▼▼ 変更点1: 再生ボタン(▶)を先頭に追加 ▼▼▼
        // テキスト部分と機能を完全に分けます
        const playBtn = document.createElement('span');
        playBtn.className = 'play-btn'; // 後でCSSでデザイン
        playBtn.textContent = '▶'; 
        playBtn.onclick = (e) => {
            e.stopPropagation(); // 親への伝播を止める
            onLineClick(idx);    // ここを押した時だけシークする
        };
        pEn.appendChild(playBtn);

        // 話者表示
        if (ev.speaker) {
            const speakerSpan = document.createElement('span');
            speakerSpan.className = 'speaker-name';
            speakerSpan.textContent = ev.speaker + ': ';
            pEn.appendChild(speakerSpan);
        }

        // 単語クリック対応
        const words = ev.text.split(/\s+/).filter(Boolean);
        words.forEach(w => {
            const span = document.createElement('span');
            span.textContent = w;
            span.className = 'clickable-word';
            span.onclick = (e) => {
                e.stopPropagation(); // ここを押しても動画は飛ばない
                // 前後の記号を取り除く（I'm / don't の ' は残す）
                const clean = w.replace(/’/g, "'").replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "");
                if(clean.trim()) showDictionaryModal(clean);
            };
            pEn.appendChild(span);
        });

        // お気に入り★ボタン
        const starEn = createStar(idx);
        pEn.appendChild(starEn);
        
        // ★重要: 行全体(pEn)のクリックイベントは削除しました
        // これで「文字の隙間」を押しても動画が勝手に飛ばなくなります

        // --- 日本語字幕 ---
        const pJa = document.createElement('p');
        pJa.className = 'subtitle-line';
        pJa.dataset.index = idx;

        // 日本語側にも再生ボタンをつける
        const playBtnJa = document.createElement('span');
        playBtnJa.className = 'play-btn';
        playBtnJa.textContent = '▶';
        playBtnJa.onclick = (e) => {
            e.stopPropagation();
            onLineClick(idx);
        };
        pJa.appendChild(playBtnJa);

        const textSpan = document.createElement('span');
        textSpan.textContent = (ev.speaker ? ev.speaker + ' : ' : '') + ev.translated;
        pJa.appendChild(textSpan);
        
        const starJa = createStar(idx);
        pJa.appendChild(starJa);

        // お気に入り状態反映
        const saved = wordbook.some(w => w.en === ev.text && w.ja === ev.translated);
        if(saved) {
            starEn.classList.add('star-active');
            starJa.classList.add('star-active');
        }

        fragEn.appendChild(pEn);
        fragJa.appendChild(pJa);
    });

    enBox.appendChild(fragEn);
    jaBox.appendChild(fragJa);
    enItems = Array.from(enBox.querySelectorAll('p'));
    jaItems = Array.from(jaBox.querySelectorAll('p'));
    attachScrollWatchers();
}

function createStar(idx) {
    const s = document.createElement('span');
    s.className = 'star-icon';
    s.textContent = '★';
    s.onclick = (e) => { e.stopPropagation(); toggleWordbook(idx); };
    return s;
}

// 辞書モーダル
async function showDictionaryModal(word) {
    const modal = document.getElementById('dict-modal');
    const resultArea = document.getElementById('modal-result-area');
    const closeBtn = document.querySelector('.close-modal-btn');
    if(!modal) return;

    modal.classList.remove('hidden');
    closeBtn.onclick = () => modal.classList.add('hidden');
    modal.onclick = (e) => { if(e.target===modal) modal.classList.add('hidden'); };

    resultArea.innerHTML = `<div style="text-align:center; padding:20px;">
        <p style="color:#ff8b5e; animation:blink 1s infinite;">AI検索中...</p>
        <p></p></div>`;
    resultArea.querySelector('p:last-child').textContent = `"${word}"`;

    if(ytplayer && typeof ytplayer.pauseVideo === 'function') ytplayer.pauseVideo();

    const esc = (t) => String(t ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    let data = null;
    let aiError = null;
    let source = 'AI辞書';

    // 1) AI辞書(GAS)に問い合わせる
    try {
        const res = await fetch(GAS_API_URL, {
            method: 'POST',
            headers: {'Content-Type': 'text/plain'},
            body: JSON.stringify({word: word})
        });
        if(!res.ok) throw new Error(`HTTP ${res.status}`);
        data = await res.json();
        // GASはエラー時も {word:"Error", partOfSpeech:"Error", definition:"検索に失敗しました: ..."} を返すので判定する
        if(!data || data.error || !data.definition || data.word === 'Error' || data.partOfSpeech === 'Error') {
            throw new Error(data?.error || data?.definition || '辞書データが空です');
        }
    } catch(e) {
        console.error('[AI辞書エラー]', e);
        aiError = e;
        data = null;
    }

    // 2) AI辞書が使えないときは、サイト内の辞書(json/dictionary/words.json)を探す
    if(!data) {
        try {
            const local = await loadLocalDictionary();
            const hit = local[word.toLowerCase()] || local[word.toLowerCase().replace(/'s$/, '')];
            if(hit) { data = hit; source = '内蔵辞書'; }
        } catch(e) {
            console.error('[内蔵辞書エラー]', e);
        }
    }

    // 3) どちらにもなければエラー表示（単語帳ボタンは出さない）
    if(!data) {
        resultArea.innerHTML = `<h3>${esc(word)}</h3>
            <p style="color:#ff6b6b">意味を取得できませんでした。</p>
            <p style="font-size:0.85em;color:#999">AI辞書が現在使えません。時間をおいて再度お試しください。</p>`;
        if(aiError) {
            const detail = document.createElement('p');
            detail.style.cssText = 'font-size:0.75em;color:#666;margin-top:10px';
            detail.textContent = '詳細: ' + aiError.message;
            resultArea.appendChild(detail);
        }
        return;
    }

    let html = `<h3>${esc(data.word || word)} <span class="part-of-speech">${esc(data.partOfSpeech)}</span></h3>
    <dl><dt>定義</dt><dd>${esc(data.definition)}</dd></dl>`;
    if(data.examples?.length) {
        html += '<dt>例文</dt><ul>' + data.examples.map(ex=>`<li style="font-size:0.9em;color:#ccc">${esc(ex)}</li>`).join('') + '</ul>';
    }
    if(source !== 'AI辞書') {
        html += `<p style="font-size:0.75em;color:#999;margin-top:10px">※AI辞書が使えないため、${source}の結果を表示しています</p>`;
    }
    html += `<div style="margin-top:20px; text-align:right;">
    <button type="button" class="add-wordbook-btn" style="padding:8px;background:#ff8b5e;border:none;border-radius:4px;color:#fff;cursor:pointer">+ 単語帳に追加</button></div>`;

    resultArea.innerHTML = html;
    // onclick="...('I'm')" だと ' で壊れるので、JSから直接イベントを付ける
    resultArea.querySelector('.add-wordbook-btn').addEventListener('click', () => addToWordbook(data.word || word));
}

// サイト内の辞書を一度だけ読み込む
let localDictionaryPromise = null;
function loadLocalDictionary() {
    if(!localDictionaryPromise) {
        localDictionaryPromise = fetch('json/dictionary/words.json')
            .then(r => { if(!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
            .catch(e => { localDictionaryPromise = null; throw e; });
    }
    return localDictionaryPromise;
}

// 単語帳・スクロール関連 (短縮版)
function saveWordbook() {
    localStorage.setItem("wordbook", JSON.stringify(wordbook));
    if(window.renderWordbook) window.renderWordbook();
}
window.saveWordbook = saveWordbook;

// --- ここから追記 ---

// AI辞書など外部から単語を追加するための関数
function addToWordbook(wordText) {
    // すでに同じ英語が登録されていないかチェック
    const isAlreadySaved = wordbook.some(w => w.en === wordText);
    
    if (isAlreadySaved) {
        alert(`「${wordText}」はすでに単語帳に追加されています。`);
        return;
    }

    // 単語帳に追加 (日本語訳はAI辞書からの追加とわかるようにしておく)
    wordbook.push({ en: wordText, ja: "（AI辞書から追加）" });
    
    // 保存処理を実行
    saveWordbook();
    
    // 字幕の★マークの状態も更新するために再描画
    renderSubtitles();
    
    alert(`「${wordText}」を単語帳に追加しました！`);
}

// AI辞書のHTML側の onclick="addToWordbook(...)" から呼べるようにグローバルに公開する
window.addToWordbook = addToWordbook;

// --- 追記ここまで ---

function toggleWordbook(idx) {
    const ev = eventsData[idx];
    const pair = { en: ev.text, ja: ev.translated };
    const exists = wordbook.some(w => w.en === pair.en && w.ja === pair.ja);
    
    if(exists) wordbook = wordbook.filter(w => !(w.en === pair.en && w.ja === pair.ja));
    else wordbook.push(pair);
    
    saveWordbook();
    renderSubtitles(); // 簡易的に再描画でスター更新
}

function attachScrollWatchers() {
    if (!enBox || !jaBox) return;
    btnUp = document.getElementById('scroll-up-btn');
    btnDown = document.getElementById('scroll-down-btn');
    
    const handler = () => {
        if(isAnimating) return;
        updateScrollButtonsVisual();
    };

    enBox.addEventListener('scroll', handler, {passive:true});
    jaBox.addEventListener('scroll', handler, {passive:true});
    
    // ボタンクリック処理はHTML側のonclick等は非推奨のためここで設定
    if(btnUp && !btnUp._bound) {
        btnUp.addEventListener('click', () => manualScroll(true));
        btnUp._bound = true;
    }
    if(btnDown && !btnDown._bound) {
        btnDown.addEventListener('click', () => manualScroll(false));
        btnDown._bound = true;
    }
}

function manualScroll(isUp) {
    // 簡易実装: 現在位置から上下へ
    // 実際は activeIndex を元に計算
    if(activeIndex < 0) activeIndex = 0;
    // ... (細かい制御は省略、必要なら元のコードのロジックを使用) ...
    // ここでは単純に activeIndex の位置へ戻る動きにする
    onLineClick(activeIndex); 
}

function bindTabButtons() {
    const tabs = document.querySelectorAll('.tab-button');
    const contents = document.querySelectorAll('.lang-text');
    tabs.forEach((btn, i) => {
        btn.addEventListener('click', () => {
            tabs.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            contents.forEach((c, ci) => c.classList.toggle('active', ci===i));
            if(isAutoScroll) onLineClick(activeIndex >=0 ? activeIndex : 0);
        });
    });
}

function onPlayerStateChange(e) {
    if (e.data === YT.PlayerState.PLAYING) {
        if (activeIndex === -1 && eventsData.length) onLineClick(0);
        if (subtitleInterval) clearInterval(subtitleInterval);
        subtitleInterval = setInterval(() => {
            if(!ytplayer || !eventsData.length) return;
            const t = ytplayer.getCurrentTime();
            let newIdx = -1;
            for(let i=0; i<eventsData.length; i++) {
                const next = eventsData[i+1]?.start ?? Infinity;
                if(t >= eventsData[i].start && t < next) { newIdx = i; break; }
            }
            if(newIdx !== -1 && newIdx !== activeIndex) {
                updateHighlight(newIdx);
                if(isAutoScroll) {
                    const box = enBox.classList.contains('active') ? enBox : jaBox;
                    const items = enBox.classList.contains('active') ? enItems : jaItems;
                    if(items[newIdx]) animateScrollTo(computeIdealScrollTop(box, items[newIdx]));
                }
            }
        }, 100);
    }
}

// 実行開始
window.addEventListener('DOMContentLoaded', init);
