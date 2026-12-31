import { TestBed } from '@angular/core/testing';
import type { TopicEntry } from '../../../shared/ipc-api';
import type { SdkTaskRecord } from '../../../shared/plugin-api';
import { I18nService } from '../i18n';
import { dayLabel, dueLabel, entryHint, monthLabel, placeLabel, taskText } from './topic-text';

const NOW = new Date(2026, 11, 24, 9);
const entry = (is: Partial<TopicEntry>): TopicEntry => ({ path: 'Home/Offers.md', source: 'daily', time: null, note: null, heading: '', ...is }) as TopicEntry;

describe('the labels of the topic page', () => {
  it('names the day, the place and where the date comes from', () => {
    const texts = TestBed.inject(I18nService);
    expect([dayLabel(texts, '2026-12-24', NOW), dayLabel(texts, '2026-12-22', NOW), monthLabel(texts, '2026-12')]).toEqual(['Today', 'Tue, Dec 22', 'December 2026']);
    expect([entry({ time: '18:40', heading: 'Call' }), entry({ note: 'Offers', heading: 'Wood' }), entry({ note: 'Offers' })].map(placeLabel)).toEqual(['18:40, Call', 'Offers, Wood', 'Offers']);
    expect(entryHint(texts, entry({ source: 'file' }))).toBe("Open Offers.md. The date is the file's last change.");
    expect(entryHint(texts, entry({ source: 'updated' }))).toBe("Open Offers.md. The date is the note's `updated`.");
  });

  it('says which due date has passed', () => {
    const texts = TestBed.inject(I18nService);
    expect(['2026-12-23', '2026-12-24', '2027-01-04'].map((due) => dueLabel(texts, due, NOW))).toEqual([
      { text: 'Dec 23', state: 'late' },
      { text: 'Today', state: 'today' },
      { text: 'Jan 4, 2027', state: 'later' },
    ]);
    expect(['2026-12-24 17:00', '2026-12-20 09:00'].map((remind) => dueLabel(texts, '2026-12-24', NOW, remind).text)).toEqual(['Today 17:00', 'Today']);
  });

  it('leaves the topic itself out of a task, and no other tag', () => {
    const text = (words: string): string => taskText({ text: words } as SdkTaskRecord, 'garden');
    expect([text('Order planks #Garden'), text('Paint #garden/shed'), text('#garden')]).toEqual(['Order planks', 'Paint #garden/shed', '#garden']);
  });
});
