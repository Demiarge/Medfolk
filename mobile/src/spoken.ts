const SPOKEN: [RegExp, string][] = [
  [/(\d)½/g, '$1 and a half'],
  [/½/g, 'half'],
  [/\bmcg\b/gi, 'micrograms'],
  [/\bmg\b/gi, 'milligrams'],
  [/\bml\b/gi, 'milliliters'],
];

/** TalkBack reads "mg" letter by letter; spell units out for screen-reader labels. */
export function spoken(text: string): string {
  return SPOKEN.reduce((out, [pattern, word]) => out.replace(pattern, word), text);
}
