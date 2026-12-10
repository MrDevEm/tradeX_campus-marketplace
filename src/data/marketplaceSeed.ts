import type { CarouselItem, CategoryItem, Conversation } from '../types/marketplace';

export const CAROUSEL_ITEMS: CarouselItem[] = [
  { src: '/images/products/backpack.webp', name: 'Backpack', bg: '#f4f4f4' },
  { src: '/images/products/eye-glasses.jpg', name: 'Eye Glasses', bg: '#b7c88a' },
  { src: '/images/products/headphones.jpg', name: 'Headphones', bg: '#9bd4c2' },
  { src: '/images/products/notebook.webp', name: 'Notebook', bg: '#ffffff' },
  { src: '/images/products/shoes.jpg', name: 'Shoes', bg: '#a7dc1f' },
  { src: '/images/products/skincare.jpg', name: 'Skincare', bg: '#172518' },
  { src: '/images/products/chocolate-bar.jpg', name: 'Chocolate Bar', bg: '#e8eef2' },
  { src: '/images/products/laptop.jpg', name: 'PC', bg: '#23292b' },
  { src: '/images/products/book.png', name: 'Book', bg: '#ffffff' },
  { src: '/images/products/smartphone.jpg', name: 'Smart Phone', bg: '#dad8cf' },
  { src: '/images/products/clothes.jpg', name: 'Clothes', bg: '#f3f3f3' },
  { src: '/images/products/wristwatch.jpg', name: 'Wrist Watch', bg: '#0f373f' },
];

export const CATEGORIES_DATA: CategoryItem[] = [
  {
    id: 'Electronics',
    name: 'Electronics',
    icon: `
      <svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <rect class="cat-duotone" x="4.5" y="6.5" width="19" height="12.5" rx="2.4" />
        <path d="M2.5 21.5h23" />
        <path d="M10.5 21.5l1 1.2h5l1-1.2" />
        <g class="cat-anim-pulse">
          <path d="M10.8 11.4a4.6 4.6 0 0 1 6.4 0" />
          <path d="M12.6 13.5a2.1 2.1 0 0 1 2.8 0" />
          <circle cx="14" cy="15.4" r="0.8" fill="currentColor" stroke="none" />
        </g>
      </svg>
    `,
  },
  {
    id: 'Books',
    name: 'Books & Study',
    icon: `
      <svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path class="cat-duotone" d="M3.5 7.2c3-.8 6.8-.3 10.5 1.8v13.2c-3.7-2-7.5-2.4-10.5-1.5V7.2z" />
        <path class="cat-duotone" d="M24.5 7.2c-3-.8-6.8-.3-10.5 1.8v13.2c3.7-2 7.5-2.4 10.5-1.5V7.2z" />
        <path d="M7 11.6h3.8M7 15.2h3.4" />
        <path class="cat-anim-bookmark" d="M18 4.4h3.2v6.4l-1.6-1.3-1.6 1.3V4.4z" fill="currentColor" fill-opacity="0.22" />
      </svg>
    `,
  },
  {
    id: 'Fashion',
    name: 'Clothing & Shoes',
    icon: `
      <svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <g class="cat-anim-tilt">
          <path class="cat-duotone" d="M4.2 17.8l1.2-7.6c.2-1 .9-1.7 1.9-1.9l2.4-.5c1.1 1.7 3.3 2.1 4.8.7l4.6 5.2c1.1 1.2 2.7 1.8 4.4 2 .7.1 1.2.7 1.2 1.4v2.3c0 .9-.7 1.6-1.6 1.6H5.8c-.9 0-1.6-.7-1.6-1.6v-1.6z" />
          <path d="M4.4 18.2h20.2" />
          <path d="M13.8 11.8l1.8-1.4M15.8 13.9l1.8-1.3" />
        </g>
      </svg>
    `,
  },
  {
    id: 'Other',
    name: 'Other',
    icon: `
      <svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <rect class="cat-duotone" x="4.5" y="4.5" width="8" height="8" rx="2.2" />
        <rect class="cat-duotone" x="15.5" y="4.5" width="8" height="8" rx="2.2" />
        <rect class="cat-duotone" x="4.5" y="15.5" width="8" height="8" rx="2.2" />
        <g class="cat-anim-pulse">
          <circle cx="19.5" cy="19.5" r="4" />
          <path d="M19.5 17.7v3.6M17.7 19.5h3.6" />
        </g>
      </svg>
    `,
  },
  {
    id: 'Accessories',
    name: 'Accessories',
    icon: `
      <svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M10.4 6.6l.8-2.9h5.6l.8 2.9" />
        <path d="M10.4 21.4l.8 2.9h5.6l.8-2.9" />
        <circle class="cat-duotone" cx="14" cy="14" r="6.6" />
        <circle cx="14" cy="14" r="1.1" fill="currentColor" stroke="none" />
        <path d="M14 14l2.4 1.6" />
        <path class="cat-anim-hand" d="M14 14V9.8" />
        <path d="M20.8 12.6v2.8" />
      </svg>
    `,
  },
  {
    id: 'Free',
    name: 'Free Corner',
    icon: `
      <svg viewBox="0 0 28 28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <rect class="cat-duotone" x="5.2" y="12.5" width="17.6" height="10.8" rx="2" />
        <path d="M14 12.5v10.8" />
        <g class="cat-anim-lid">
          <rect x="3.8" y="8.6" width="20.4" height="3.9" rx="1.2" fill="currentColor" fill-opacity="0.14" />
          <path d="M14 8.6C14 6.2 11.4 4.8 9.8 6c-1.3 1-.3 2.6 1.5 2.6H14z" />
          <path d="M14 8.6C14 6.2 16.6 4.8 18.2 6c1.3 1 .3 2.6-1.5 2.6H14z" />
        </g>
        <g class="cat-anim-spark">
          <path d="M22.8 4.4v2.8M21.4 5.8h2.8" stroke-width="1.6" />
          <circle cx="5.2" cy="5.2" r="1" fill="currentColor" stroke="none" />
        </g>
      </svg>
    `,
  },
];


export const INITIAL_CONVERSATIONS: Conversation[] = [];
