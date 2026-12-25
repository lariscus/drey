/** The topic page's doc kind and its tab keys: `topic://<tag>`, so a topic has one tab. */
export const TOPIC_DOC_KIND = 'topic';

const PREFIX = 'topic://';

/** The bare, lower-case name the notes' tags are compared with; null for what is no name. */
export function topicOf(tag: unknown): string | null {
  const name = typeof tag === 'string' ? tag.trim().toLowerCase().replace(/^#/, '') : '';
  return name === '' ? null : name;
}

export function topicKey(topic: string): string {
  return PREFIX + topic;
}

export function topicOfKey(key: string): string | null {
  return key.startsWith(PREFIX) ? topicOf(key.slice(PREFIX.length)) : null;
}
