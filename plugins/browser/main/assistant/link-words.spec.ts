import { describe, expect, it } from 'vitest';
import { addressActs, labelActs } from './link-words.js';

const at = (path: string): boolean => addressActs(`https://ferries.example${path}`);

describe('a link that does more than lead somewhere', () => {
  it.each(['Delete', 'Buchen', 'Bestellen', 'Place order', 'Subscribe', 'Abonnieren', 'Senden', 'Publish', 'Reset', 'Close account', 'Leave group', 'Block user', 'Yes', 'Add to cart', 'Jetzt kostenpflichtig bestellen', 'Rückgängig', 'Order', 'deleteItem'])('says so by its words: %s', (label) => {
    expect(labelActs(label)).toBe(true);
  });

  it.each(['Cancellation policy', 'Payment methods', 'Purchases', 'Zahlungen', 'Bestätigungen', 'Agreement', 'Verkaufte Artikel', 'Change booking', 'Order 5', 'Alle Folgen', 'Booking details', 'Next'])('is not one that names a thing: %s', (label) => {
    expect(labelActs(label)).toBe(false);
  });

  it.each(['/items/5/delete', '/i?a=5&op=trash', '/order/5/place', '/account/close', '/inv/5/yes', '/x?do=deleteItem', '/%2564elete', '/m/5/leave-group', '/cart#checkout'])('says so by its address: %s', (path) => {
    expect(at(path)).toBe(true);
  });

  it.each(['/help/cancellation-policy', '/order/5', '/post/5', '/trips?page=2&order=asc', '/zahlungen', '/my-trip/change'])('is not one whose address names a thing: %s', (path) => {
    expect(at(path)).toBe(false);
  });

  it('is one whose words are cut', () => {
    expect(labelActs(`${'x'.repeat(500)} …`)).toBe(true);
  });
});
