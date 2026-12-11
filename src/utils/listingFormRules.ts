/** Shared student/admin rules. Exchange locations are agreed privately in chat. */
export function initListingFormRules(options: {
  type: HTMLSelectElement | null;
  price: HTMLInputElement | null;
  description: HTMLTextAreaElement | null;
  priceUnit?: HTMLSelectElement | null;
}) {
  const label = options.description?.parentElement?.querySelector('label');
  const descriptionLabel = label?.textContent || 'Description';
  const sync = () => {
    const swap = options.type?.value === 'Swap';
    const withoutPrice = swap || options.type?.value === 'Giveaway';
    if (options.price) {
      options.price.disabled = withoutPrice;
      options.price.required = !withoutPrice;
      const group = options.price.closest<HTMLElement>('.form-group, .admin-field-group');
      if (group) group.hidden = withoutPrice;
      if (withoutPrice) options.price.value = '0';
    }
    if (options.priceUnit) {
      options.priceUnit.disabled = withoutPrice;
      const group = options.priceUnit.closest<HTMLElement>('.form-group, .admin-field-group');
      if (group) group.hidden = withoutPrice;
    }
    if (label) label.textContent = swap ? 'Swap description (required)' : options.type?.value === 'Giveaway' ? 'Description (optional)' : descriptionLabel;
    if (options.description) {
      options.description.required = swap;
      options.description.setAttribute('aria-required', String(swap));
      options.description.setCustomValidity(swap && !options.description.value.trim() ? 'Describe what you would like to swap for.' : '');
    }
  };
  options.type?.addEventListener('change', sync);
  options.description?.addEventListener('input', sync);
  sync();
  return sync;
}
