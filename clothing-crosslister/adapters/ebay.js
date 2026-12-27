// eBay: what to fill, in order. Selectors are in selectors.json under "ebay".
// Step 1 (/sl/prelist/...) searches for your item. You choose the match and condition there.
// Step 2 (/lstng...) is the real form.
{
  const preStep = () => location.pathname.startsWith('/sl/prelist');

  XL.start({
    id: 'ebay',
    preStep,
    // eBay saves drafts, so a reload must not fill the form or attach the photos again.
    savesDraft: true,
    draftKey: () => new URLSearchParams(location.search).get('draftId'),
    message: () =>
      preStep()
        ? 'Step 1: search, pick a match (or continue without one) and the condition. The form on the next page is filled for you.'
        : '',
    fields: (p) => [
      { key: 'prelistSearch', label: 'Item search', kind: 'text', value: p.title, step: preStep },
      { key: 'title', label: 'Title', kind: 'text', value: p.title },
      { key: 'description', label: 'Description', kind: 'text', value: p.description },
      { key: 'price', label: 'Item price', kind: 'text', numeric: true, value: p.price },
      { key: 'photos', label: 'Photos', kind: 'photos', value: p.photoCount },
    ],
    manual: (p) => [
      { label: 'Condition', value: p.condition[0], step: preStep },
      { label: 'Format', note: 'Choose Buy It Now so the price matches your other listings' },
      { label: 'Category', value: p.category },
      { label: 'Condition', value: p.condition[0] },
      { label: 'Brand', value: p.brand },
      { label: 'Size', value: p.size },
      { label: 'Color', value: p.color },
      { label: 'Shipping', note: 'Choose the shipping policy or package size' },
    ],
  });
}
