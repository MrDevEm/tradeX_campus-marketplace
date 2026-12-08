import './styles/index.css';

import { initAdmin } from './features/admin';
import { initAuth } from './features/auth';
import { initHeroCarousel } from './features/carousel';
import { initDashboard } from './features/dashboard';
import { initMarketplace } from './features/marketplace';
import { initMessaging } from './features/messaging';
import { initNavbar } from './features/navbar';
import type { Listing } from './types/marketplace';

function bootstrapTradeX(): void {
  initHeroCarousel();
  initNavbar();
  initAuth();

  let messagingCtrl: ReturnType<typeof initMessaging> | null = null;

  const marketplaceCtrl = initMarketplace({
    onOpenChatForListing: (item: Listing) => {
      messagingCtrl?.openChatForListing(item);
    },
  });

  initAdmin(marketplaceCtrl);

  messagingCtrl = initMessaging({
    getListings: marketplaceCtrl.getListings,
    openItemDetails: marketplaceCtrl.openItemDetails,
    getSelectedListing: marketplaceCtrl.getSelectedListing,
  });

  initDashboard({
    openCreateListingModal: marketplaceCtrl.openCreateListingModal,
    openEditListingModal: marketplaceCtrl.openEditListingModal,
    openInboxModal: messagingCtrl.openInboxModal,
    getListings: marketplaceCtrl.getListings,
    openItemDetails: marketplaceCtrl.openItemDetails,
    addListing: marketplaceCtrl.addListing,
    updateListing: marketplaceCtrl.updateListing,
    deleteListing: marketplaceCtrl.deleteListing,
    subscribeListings: marketplaceCtrl.subscribe,
  });

  const modalDetails = document.getElementById('modal-details');
  const modalCreate = document.getElementById('modal-create-listing');
  const modalAuth = document.getElementById('modal-auth');
  const modalMsg = messagingCtrl.modalMsg;

  [modalDetails, modalCreate, modalMsg, modalAuth].forEach((m) => {
    if (!m) return;
    m.addEventListener('click', (e) => {
      if (e.target === m) {
        if (m === modalMsg) messagingCtrl?.closeChatModal();
        else m.classList.remove('is-open');
      }
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (modalMsg && modalMsg.classList.contains('is-open')) {
      messagingCtrl?.closeChatModal();
      return;
    }
    [modalDetails, modalCreate, modalAuth].forEach((m) => {
      if (m && m.classList.contains('is-open')) {
        m.classList.remove('is-open');
      }
    });
  });
}

bootstrapTradeX();
