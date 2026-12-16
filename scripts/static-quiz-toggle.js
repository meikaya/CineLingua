'use strict';

/**
 * クイズセクションの答え表示/非表示を切り替えるロジック
 * クイズは後から(JSONを読み込んでから)作られるので、
 * 親要素でクリックを受け取る「イベント委任」にしている
 */
document.addEventListener('click', function (e) {
    const button = e.target.closest('.answer-button');
    if (!button) return;

    const container = button.closest('.answer-container');
    const answerText = container && container.querySelector('.answer-text');
    if (!answerText) return;

    answerText.classList.toggle('hidden');
    button.textContent = answerText.classList.contains('hidden') ? '答えを表示' : '答えを非表示';
});
