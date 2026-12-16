'use strict';

// --- スライダーで動画がない作品（リンクなし）に「準備中」を重ねる ---
document.querySelectorAll('.swiper-slide').forEach((slide) => {
  if (!slide.querySelector('a')) slide.classList.add('coming-soon-slide');
});

const swiper = new Swiper(".swiper", {
  centeredSlides: true, 
  loop: true, 
  loopAdditionalSlides: 2,
  
  // スライド間の隙間を20pxにする
  spaceBetween: 20,

  speed: 1500, 
  slidesPerView: 3.5, 
  autoplay: { 
    delay: 1000, 
    disableOnInteraction: false, 
  },
  pagination: {
    el: ".swiper-pagination",
    clickable: true,
  },
  navigation: {
    nextEl: ".swiper-button-next",
    prevEl: ".swiper-button-prev",
  },
});

// --- 動画がまだない作品（リンクなしの画像）を「準備中」カードで包む ---
document.querySelectorAll('.container-img > img').forEach((img) => {
  const card = document.createElement('span');
  card.className = 'coming-soon';
  card.title = 'この作品は準備中です';
  img.replaceWith(card);
  card.appendChild(img);
});
