// Poshmark: what to fill, in order. Selectors are in selectors.json under "poshmark".
XL.start({
  id: 'poshmark',
  fields: (p) => [
    { key: 'title', label: 'Title', kind: 'text', value: p.title },
    { key: 'description', label: 'Description', kind: 'text', value: p.description },
    { key: 'price', label: 'Listing price', kind: 'text', numeric: true, value: p.price },
    { key: 'brand', label: 'Brand', kind: 'typeahead', value: p.brand },
    { key: 'condition', label: 'Condition', kind: 'choice', value: p.condition },
    // Last, because adding photos opens Poshmark's crop window over the form.
    { key: 'photos', label: 'Photos', kind: 'photos', value: p.photoCount },
  ],
  manual: (p) => [
    { label: 'Photo window', note: 'If a crop or cover-photo window opens, confirm it' },
    { label: 'Category', value: p.category },
    { label: 'Size', value: p.size },
    { label: 'Color', value: p.color },
    { label: 'Original price', note: 'Your listing form has no original price. Enter it if Poshmark asks' },
  ],
});
