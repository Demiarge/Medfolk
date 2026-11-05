import { spoken } from './spoken';

describe('spoken', () => {
  it('spells out units and halves for TalkBack', () => {
    expect(spoken('Paracetamol 500 mg')).toBe('Paracetamol 500 milligrams');
    expect(spoken('1½ tablets · After eating')).toBe('1 and a half tablets · After eating');
    expect(spoken('½ tablet')).toBe('half tablet');
    expect(spoken('5 ml')).toBe('5 milliliters');
  });
});
