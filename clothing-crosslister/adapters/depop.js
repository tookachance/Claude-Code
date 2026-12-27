// Depop: what to fill, in order. Selectors are in selectors.json under "depop".
XL.start({
  id: 'depop',
  fields: (p) => [
    // Depop has no title box. lib/format.js puts the title on the description's first line.
    { key: 'description', label: 'Description (title, text, hashtags)', kind: 'text', value: p.description },
    { key: 'price', label: 'Price', kind: 'text', numeric: true, value: p.price },
    { key: 'photos', label: 'Photos', kind: 'photos', value: p.photoCount },
    { key: 'brand', label: 'Brand', kind: 'typeahead', value: p.brand },
    { key: 'condition', label: 'Condition', kind: 'choice', value: p.condition },
  ],
  manual: (p) => [
    { label: 'Category', value: p.category },
    { label: 'Size', value: p.size },
    { label: 'Color', value: p.color },
    { label: 'Shipping', note: 'Choose the package size or shipping price' },
  ],
});
