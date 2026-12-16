'use strict';

// =========================================
// contents-1.js - 映画・洋画ページ
// =========================================

// --- スライダーで動画がない作品（リンクなし）に「準備中」を重ねる ---
document.querySelectorAll('.swiper-slide').forEach((slide) => {
  if (!slide.querySelector('a')) slide.classList.add('coming-soon-slide');
});

// --- 上部のスライドショー（トップページと同じ動き） ---
if (typeof Swiper === 'function') {
  new Swiper('.swiper', {
    centeredSlides: true,
    loop: true,
    loopAdditionalSlides: 2,
    spaceBetween: 20, // スライド間の隙間
    speed: 1500,
    slidesPerView: 3.5,
    autoplay: {
      delay: 1000,
      disableOnInteraction: false,
    },
    pagination: {
      el: '.swiper-pagination',
      clickable: true,
    },
    navigation: {
      nextEl: '.swiper-button-next',
      prevEl: '.swiper-button-prev',
    },
  });
} else {
  console.warn('Swiperが読み込めなかったため、スライドショーを表示できません');
}

// --- 動画がまだない作品（リンクなしの画像）を「準備中」カードで包む ---
document.querySelectorAll('.container-img > img').forEach((img) => {
  const card = document.createElement('span');
  card.className = 'coming-soon';
  card.title = 'この作品は準備中です';
  img.replaceWith(card);
  card.appendChild(img);
});

// --- 「ランキング」の見出しがある枠に印を付ける（順位バッジ用） ---
document.querySelectorAll('.container').forEach((section) => {
  const h1 = section.querySelector('h1');
  if (h1 && h1.textContent.trim() === 'ランキング') {
    section.classList.add('ranking');
  }
});
