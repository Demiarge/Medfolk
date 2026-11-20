import {
  callSheetOrder,
  contactUrl,
  normalizeContacts,
  whatsappDigits,
  type ContactLike,
} from './contacts';

describe('contact links', () => {
  it('builds a link per kind', () => {
    expect(contactUrl('phone', '01711-000 000')).toBe('tel:01711000000');
    expect(contactUrl('phone', '+880 1711 000000')).toBe('tel:+8801711000000');
    expect(contactUrl('whatsapp', '01711 000000')).toBe('https://wa.me/8801711000000');
    expect(contactUrl('whatsapp', '+880 1711-000000')).toBe('https://wa.me/8801711000000');
    expect(contactUrl('email', 'serial@medinova.com')).toBe('mailto:serial@medinova.com');
    expect(contactUrl('email', 'not an email')).toBeNull();
    expect(contactUrl('website', 'medinovabd.com')).toBe('https://medinovabd.com');
    expect(contactUrl('website', 'http://x.org')).toBe('http://x.org');
    expect(contactUrl('other', 'Room 5, 2nd floor')).toBeNull();
    expect(contactUrl('phone', '   ')).toBeNull();
  });

  it('only adds the country code to local Bangladeshi mobiles', () => {
    expect(whatsappDigits('01811222333')).toBe('8801811222333');
    expect(whatsappDigits('+44 20 7946 0000')).toBe('442079460000');
  });

  it('lists clinic contacts first, in their order, without deleted ones', () => {
    const c = (id: string, ownerType: 'clinic' | 'doctor', sortOrder: number, deleted = false) =>
      ({
        id,
        ownerType,
        kind: 'phone',
        label: null,
        value: id,
        sortOrder,
        deletedAt: deleted ? 1 : null,
      }) satisfies ContactLike;
    const order = callSheetOrder(
      [c('reception', 'clinic', 1), c('serial', 'clinic', 0), c('old', 'clinic', 2, true)],
      [c('doctor', 'doctor', 0)],
    );
    expect(order.map((x) => x.id)).toEqual(['serial', 'reception', 'doctor']);
  });

  it('drops blank rows and trims', () => {
    expect(
      normalizeContacts([
        { kind: 'phone', label: ' Serial ', value: ' 0171 ' },
        { kind: 'email', label: '', value: '  ' },
      ]),
    ).toEqual([{ kind: 'phone', label: 'Serial', value: '0171' }]);
  });
});
