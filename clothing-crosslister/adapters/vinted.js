// Vinted: what to fill, in order. Selectors are in selectors.json under "vinted".
// Brand and condition only appear after you pick a category; they are filled then.
XL.start({
  id: 'vinted',
  message: () => 'Pick the category first. Vinted then shows brand and condition, and they fill in on their own.',
  fields: (p) => [
    { key: 'title', label: 'Title', kind: 'text', value: p.title },
    { key: 'description', label: 'Description', kind: 'text', value: p.description },
    { key: 'price', label: 'Price', kind: 'text', numeric: true, value: p.price },
    { key: 'photos', label: 'Photos', kind: 'photos', value: p.photoCount },
    { key: 'brand', label: 'Brand', kind: 'typeahead', value: p.brand },
    { key: 'condition', label: 'Condition', kind: 'choice', value: p.condition },
  ],
  manual: (p) => [
    { label: 'Category', value: p.category },
    { label: 'Size', value: p.size },
    { label: 'Color', value: p.color },
    { label: 'Package size', note: 'Choose the shipping size' },
  ],
});
